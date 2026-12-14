import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import { api } from './api.ts';
import { config } from './config.ts';
import { HttpError } from './http-error.ts';

// API này điều khiển browser đã đăng nhập và đọc được mật khẩu, nên chỉ nhận lệnh từ chính giao diện của nó.
// Kiểm tra Host chặn DNS rebinding, kiểm tra Origin chặn trang web khác lén gửi lệnh tới localhost.
const onlyOwnPage: RequestHandler = (req, _res, next) => {
  const origin = req.get('origin');
  if (!config.allowedHosts.includes(req.hostname)) throw new HttpError(403, `Tên máy ${req.hostname} chưa được phép`);
  if (origin && URL.parse(origin)?.host !== req.get('host')) throw new HttpError(403, 'Yêu cầu đến từ trang khác');
  next();
};

const onError: ErrorRequestHandler = (error, _req, res, _next) => {
  const status = typeof error?.status === 'number' ? error.status : 500;
  if (status >= 500 && !(error instanceof HttpError)) console.error(error);
  const expected = error instanceof HttpError;
  res.status(status).json({
    error: expected ? error.message : 'Backend gặp lỗi, xem log của server',
  });
};

export const app = express();
app.disable('x-powered-by');
app.use(onlyOwnPage);
app.use('/api', express.json({ limit: '5mb' }), api);
app.use('/api', () => {
  throw new HttpError(404, 'Không có API này');
});
app.use(express.static(config.webDir));
app.use(onError);
