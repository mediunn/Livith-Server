import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ImageProxyController } from './image-proxy.controller';
import { ImageProxyService } from './image-proxy.service';

@Module({
  imports: [HttpModule],
  controllers: [ImageProxyController],
  providers: [ImageProxyService],
  exports: [ImageProxyService],
})
export class ImageProxyModule {}
