import { HttpService } from '@nestjs/axios';
import { HttpStatus } from '@nestjs/common';
import { Observable, of, throwError } from 'rxjs';
import { ErrorCode } from 'src/common/enums/error-code.enum';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { ImageProxyService } from './image-proxy.service';

function upstream(
  status: number,
  headers: Record<string, string> = {},
  body: Buffer = Buffer.alloc(0),
) {
  return of({ status, headers, data: body } as any);
}

async function expectBusinessError(
  promise: Promise<unknown>,
  status: HttpStatus,
  errorCode: ErrorCode,
) {
  const err = await promise.then(
    () => {
      throw new Error('예외가 발생하지 않음');
    },
    (e) => e,
  );
  expect(err).toBeInstanceOf(BusinessException);
  expect(err.getStatus()).toBe(status);
  expect(err.errorCode).toBe(errorCode);
}

function makeRes() {
  return {
    setHeader: jest.fn(),
    sendStatus: jest.fn(),
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
    end: jest.fn(),
  } as any;
}

describe('ImageProxyService', () => {
  const IMG_URL = 'https://scontent.cdninstagram.com/img.jpg';
  let http: { get: jest.Mock };
  let svc: ImageProxyService;
  let res: any;

  beforeEach(() => {
    http = { get: jest.fn() };
    svc = new ImageProxyService(http as unknown as HttpService);
    res = makeRes();
  });

  it('url이 비어 있으면 400', async () => {
    await svc.proxyToResponse('', res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(http.get).not.toHaveBeenCalled();
  });

  it('url 형식이 잘못되면 400', async () => {
    await svc.proxyToResponse('not-a-url', res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(http.get).not.toHaveBeenCalled();
  });

  it('허용되지 않은 호스트면 403', async () => {
    await svc.proxyToResponse('https://example.com/img.jpg', res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(http.get).not.toHaveBeenCalled();
  });

  it('업스트림이 실패 상태면 그 상태 코드를 그대로 전달', async () => {
    http.get.mockReturnValue(upstream(404));
    await svc.proxyToResponse(IMG_URL, res);
    expect(res.sendStatus).toHaveBeenCalledWith(404);
  });

  it('성공하면 헤더와 본문을 내려준다', async () => {
    const buf = Buffer.from([1, 2, 3]);
    http.get.mockReturnValue(
      upstream(200, { 'content-type': 'image/png' }, buf),
    );

    await svc.proxyToResponse(IMG_URL, res);

    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'image/png');
    expect(res.setHeader).toHaveBeenCalledWith('Content-Length', '3');
    expect(res.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'public, max-age=86400',
    );
    expect(res.end).toHaveBeenCalledWith(buf);
  });

  it('HttpService를 리다이렉트 자동 추적 없이 호출한다', async () => {
    http.get.mockReturnValue(upstream(200, { 'content-type': 'image/jpeg' }));
    await svc.proxyToResponse(IMG_URL, res);

    expect(http.get).toHaveBeenCalledWith(
      IMG_URL,
      expect.objectContaining({ maxRedirects: 0, responseType: 'arraybuffer' }),
    );
  });

  it('같은 이미지를 다시 요청하면 캐시에서 내려준다', async () => {
    http.get.mockReturnValue(upstream(200, { 'content-type': 'image/jpeg' }));

    await svc.proxyToResponse(IMG_URL, res);
    await svc.proxyToResponse(IMG_URL, makeRes());

    expect(http.get).toHaveBeenCalledTimes(1);
  });

  it('동시에 같은 이미지를 요청하면 업스트림 호출은 1번만 한다', async () => {
    http.get.mockReturnValue(upstream(200, { 'content-type': 'image/jpeg' }));

    await Promise.all([
      svc.proxyToResponse(IMG_URL, makeRes()),
      svc.proxyToResponse(IMG_URL, makeRes()),
      svc.proxyToResponse(IMG_URL, makeRes()),
    ]);

    expect(http.get).toHaveBeenCalledTimes(1);
  });

  it('허용된 호스트로의 리다이렉트는 따라간다', async () => {
    const next = 'https://other.cdninstagram.com/real.jpg';
    http.get
      .mockReturnValueOnce(upstream(302, { location: next }))
      .mockReturnValueOnce(upstream(200, { 'content-type': 'image/jpeg' }));

    await svc.proxyToResponse(IMG_URL, res);

    expect(http.get).toHaveBeenNthCalledWith(2, next, expect.anything());
    expect(res.end).toHaveBeenCalled();
  });

  it('허용되지 않은 호스트로 리다이렉트되면 403 BusinessException (SSRF 방지)', async () => {
    http.get.mockReturnValueOnce(
      upstream(302, { location: 'http://169.254.169.254/latest/meta-data' }),
    );

    await expectBusinessError(
      svc.proxyToResponse(IMG_URL, res),
      HttpStatus.FORBIDDEN,
      ErrorCode.IMAGE_PROXY_FORBIDDEN_REDIRECT,
    );
    expect(http.get).toHaveBeenCalledTimes(1);
    expect(res.sendStatus).not.toHaveBeenCalled();
  });

  it('Location 헤더 없는 리다이렉트면 502 BusinessException', async () => {
    http.get.mockReturnValueOnce(upstream(302));

    await expectBusinessError(
      svc.proxyToResponse(IMG_URL, res),
      HttpStatus.BAD_GATEWAY,
      ErrorCode.IMAGE_PROXY_BAD_UPSTREAM,
    );
  });

  it('리다이렉트가 너무 많으면 502 BusinessException', async () => {
    http.get.mockReturnValue(
      upstream(302, { location: 'https://a.cdninstagram.com/loop.jpg' }),
    );

    await expectBusinessError(
      svc.proxyToResponse(IMG_URL, res),
      HttpStatus.BAD_GATEWAY,
      ErrorCode.IMAGE_PROXY_BAD_UPSTREAM,
    );
    expect(http.get).toHaveBeenCalledTimes(4);
  });

  it('이미지가 아닌 응답이면 502 BusinessException', async () => {
    http.get.mockReturnValue(upstream(200, { 'content-type': 'text/html' }));

    await expectBusinessError(
      svc.proxyToResponse(IMG_URL, res),
      HttpStatus.BAD_GATEWAY,
      ErrorCode.IMAGE_PROXY_BAD_UPSTREAM,
    );
  });

  it('리다이렉트 전체가 하나의 취소 신호를 공유한다', async () => {
    const next = 'https://other.cdninstagram.com/real.jpg';
    http.get
      .mockReturnValueOnce(upstream(302, { location: next }))
      .mockReturnValueOnce(upstream(200, { 'content-type': 'image/jpeg' }));

    await svc.proxyToResponse(IMG_URL, res);

    const firstSignal = http.get.mock.calls[0][1].signal;
    expect(firstSignal).toBeInstanceOf(AbortSignal);
    expect(http.get.mock.calls[1][1].signal).toBe(firstSignal);
    expect(http.get.mock.calls[0][1].timeout).toBeUndefined();
  });

  it('리다이렉트를 포함해 전체 8초를 넘기면 504', async () => {
    jest.useFakeTimers();
    try {
      // 응답하지 않다가 취소 신호가 오면 실패하는 업스트림
      const hang = (_url: string, config: { signal: AbortSignal }) =>
        new Observable((sub) => {
          config.signal.addEventListener('abort', () =>
            sub.error(
              Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' }),
            ),
          );
        });
      http.get
        .mockReturnValueOnce(
          upstream(302, { location: 'https://b.cdninstagram.com/x.jpg' }),
        )
        .mockImplementationOnce(hang);

      const done = svc.proxyToResponse(IMG_URL, res);
      await jest.advanceTimersByTimeAsync(8_000);
      await done;

      expect(res.sendStatus).toHaveBeenCalledWith(504);
    } finally {
      jest.useRealTimers();
    }
  });

  it('타임아웃이면 504', async () => {
    http.get.mockReturnValue(
      throwError(() =>
        Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }),
      ),
    );
    await svc.proxyToResponse(IMG_URL, res);
    expect(res.sendStatus).toHaveBeenCalledWith(504);
  });

  it('실패한 응답은 캐시하지 않는다', async () => {
    http.get
      .mockReturnValueOnce(upstream(500))
      .mockReturnValueOnce(upstream(200, { 'content-type': 'image/jpeg' }));

    await svc.proxyToResponse(IMG_URL, makeRes());
    await svc.proxyToResponse(IMG_URL, res);

    expect(http.get).toHaveBeenCalledTimes(2);
    expect(res.end).toHaveBeenCalled();
  });
});
