// Loại tài khoản: mỗi loại có trang đăng nhập và cookie phiên riêng.
export const services = ['google', 'facebook'] as const;
export type Service = (typeof services)[number];

export const serviceName: Record<Service, string> = {
  google: 'Google',
  facebook: 'Facebook',
};

// Cookie chỉ có khi đã đăng nhập: dùng để kiểm tra nhanh mà không cần mở browser.
export const sessionCookies: Record<Service, { domain: string; names: string[] }> = {
  google: {
    domain: 'google.com',
    names: ['SID', '__Secure-1PSID', '__Secure-3PSID'],
  },
  facebook: { domain: 'facebook.com', names: ['c_user'] },
};

export type LoginStatus = 'logged_in' | 'logged_out' | 'needs_verification' | 'failed' | 'logging_in';
