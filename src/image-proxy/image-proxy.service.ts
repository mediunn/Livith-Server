import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { Response } from 'express';
import { firstValueFrom } from 'rxjs';
import { ErrorCode } from 'src/common/enums/error-code.enum';
import {
  BadGatewayException,
  BusinessException,
  ForbiddenException,
} from 'src/common/exceptions/business.exception';
import { InFlightCoalescing } from 'src/recommendation/utils/in-flight-coalescing.util';
import { SwrCache } from 'src/recommendation/utils/swr-cache.util';

interface CachedImage {
  body: Buffer;
  contentType: string;
}

class UpstreamStatusError extends Error {
  constructor(readonly status: number) {
    super(`upstream status ${status}`);
  }
}

class UpstreamTimeoutError extends Error {
  constructor() {
    super('upstream timeout');
  }
}

@Injectable()
export class ImageProxyService {
  private readonly logger = new Logger(ImageProxyService.name);

  private static readonly ALLOWED_DOMAINS = [
    'instagram.com',
    'cdninstagram.com',
  ];
  /** 리다이렉트를 포함한 전체 요청 제한 시간 */
  private static readonly TIMEOUT_MS = 8_000;
  private static readonly MAX_REDIRECTS = 3;
  private static readonly MAX_BYTES = 5 * 1024 * 1024;
  private static readonly CACHE_MAX_SIZE = 100;
  private static readonly CACHE_TTL_MS = 60 * 60 * 1000;

  private readonly cache = new SwrCache<CachedImage>({
    maxSize: ImageProxyService.CACHE_MAX_SIZE,
  });
  private readonly inFlight = new InFlightCoalescing();

  constructor(private readonly http: HttpService) {}

  async proxyToResponse(urlStr: string, res: Response): Promise<void> {
    if (!urlStr) {
      res.status(400).json({ message: 'url is required' });
      return;
    }

    let target: URL;
    try {
      target = new URL(urlStr);
    } catch {
      res.status(400).json({ message: 'invalid url' });
      return;
    }

    if (!this.isAllowedUrl(target)) {
      res.status(403).json({ message: 'forbidden host' });
      return;
    }

    try {
      const image = await this.getImage(target.toString());
      this.writeImage(res, image);
    } catch (err: any) {
      // GlobalExceptionFilter에서 처리
      if (err instanceof BusinessException) throw err;

      if (err instanceof UpstreamStatusError) {
        res.sendStatus(err.status);
        return;
      }
      if (
        err instanceof UpstreamTimeoutError ||
        err?.code === 'ECONNABORTED' ||
        err?.code === 'ETIMEDOUT'
      ) {
        res.sendStatus(504);
        return;
      }
      this.logger.warn(
        `image-proxy upstream 실패: ${err instanceof Error ? err.message : String(err)}`,
      );
      res.sendStatus(502);
    }
  }

  private async getImage(url: string): Promise<CachedImage> {
    const cached = this.cache.get(url);
    if (cached) return cached.data;

    return this.inFlight.wrap(url, async () => {
      const image = await this.fetchFollowingRedirects(url);
      this.cache.set(url, image, {
        ttl: ImageProxyService.CACHE_TTL_MS,
        staleTtl: 0,
      });
      return image;
    });
  }

  private async fetchFollowingRedirects(url: string): Promise<CachedImage> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      ImageProxyService.TIMEOUT_MS,
    );

    try {
      return await this.followRedirects(url, controller.signal);
    } catch (err) {
      if (controller.signal.aborted) throw new UpstreamTimeoutError();
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 리다이렉트를 직접 따라가며 hop마다 허용 호스트를 다시 검사 (SSRF 방지) */
  private async followRedirects(
    url: string,
    signal: AbortSignal,
  ): Promise<CachedImage> {
    let current = url;

    for (let hop = 0; hop <= ImageProxyService.MAX_REDIRECTS; hop++) {
      const response = await firstValueFrom(
        this.http.get<ArrayBuffer>(current, {
          responseType: 'arraybuffer',
          signal,
          maxRedirects: 0,
          maxContentLength: ImageProxyService.MAX_BYTES,
          validateStatus: () => true,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0 Safari/537.36',
            Accept: 'image/*',
            Referer: 'https://www.instagram.com/',
          },
        }),
      );

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers['location'];
        if (!location) {
          throw new BadGatewayException(ErrorCode.IMAGE_PROXY_BAD_UPSTREAM);
        }

        const next = new URL(String(location), current);
        if (!this.isAllowedUrl(next)) {
          throw new ForbiddenException(
            ErrorCode.IMAGE_PROXY_FORBIDDEN_REDIRECT,
          );
        }

        current = next.toString();
        continue;
      }

      if (response.status < 200 || response.status >= 300) {
        throw new UpstreamStatusError(response.status);
      }

      const contentType = String(
        response.headers['content-type'] ?? 'image/jpeg',
      );
      if (!contentType.toLowerCase().startsWith('image/')) {
        throw new BadGatewayException(ErrorCode.IMAGE_PROXY_BAD_UPSTREAM);
      }

      return { body: Buffer.from(response.data), contentType };
    }

    throw new BadGatewayException(ErrorCode.IMAGE_PROXY_BAD_UPSTREAM);
  }

  private isAllowedUrl(url: URL): boolean {
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    const hostname = url.hostname.toLowerCase();
    return ImageProxyService.ALLOWED_DOMAINS.some(
      (d) => hostname === d || hostname.endsWith('.' + d),
    );
  }

  private writeImage(res: Response, image: CachedImage): void {
    res.setHeader('Content-Type', image.contentType);
    res.setHeader('Content-Length', String(image.body.length));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.end(image.body);
  }
}
