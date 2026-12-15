# Quản lý browser

Nhập danh sách tài khoản, tạo cho mỗi tài khoản một browser profile riêng, rồi bật hàng loạt hoặc bật ngẫu nhiên vài cái.

## Chạy lần đầu

Cần Linux, Node 24 trở lên, Docker và Google Chrome.

```bash
npm install
npm run setup   # tạo .env với khóa ngẫu nhiên
npm run infra   # bật MongoDB và màn hình ảo bằng Docker
npm start       # build giao diện, chạy ở http://localhost:4000
```

Những lần sau chỉ cần `npm start`. Hướng dẫn đầy đủ từng bước: `HUONG-DAN-LINUX.md`.

Máy Windows hoặc máy mới: chạy cả hệ thống bằng Docker (`docker compose up -d`), xem `HUONG-DAN-DOCKER.md`.
Hoặc cài thẳng trong WSL, xem `HUONG-DAN-WINDOWS.md`.

## Xem từ máy khác qua SSH

Hệ thống chỉ mở cổng trên chính máy chủ. Từ máy của bạn:

```bash
ssh -L 4000:localhost:4000 -L 6080:localhost:6080 user@may-chu
```

rồi vào http://localhost:4000. Nút **Xem màn hình** mở màn hình ảo nơi các browser hiện lên.
Nếu chạy `npm start` ngay trong desktop của máy thì browser hiện thẳng trên desktop, không cần màn hình ảo.

## Trình duyệt

Browser mới tạo dùng **Fingerprint-Chromium** (https://github.com/adryfish/fingerprint-chromium): mỗi browser báo
hệ điều hành, User-Agent, số nhân CPU, font... riêng và giữ nguyên qua các lần mở. Múi giờ lấy theo proxy đã gán.
Browser tạo trước đó vẫn là Google Chrome. Đổi qua lại ở trang **Browser**, ô **Chọn trình duyệt**. Mỗi loại có
thư mục riêng nên đổi lại vẫn còn đăng nhập cũ, nhưng chuyển Chrome sang Fingerprint thì phải đăng nhập lại.

Cài lần đầu:

```bash
bash scripts/install-fingerprint-chromium.sh
sudo bash scripts/allow-fingerprint-chromium.sh   # Ubuntu 23.10+ chặn sandbox nếu thiếu bước này
```

- Bản hiện tại là Chromium 150, cũ hơn Google Chrome. Tác giả công bố mã nguồn trễ khoảng một tháng.
- Muốn browser mới vẫn dùng Chrome: `DEFAULT_ENGINE=chrome` trong `.env`.

## Proxy

Ở trang **Proxy**, dán mỗi dòng một proxy: `host:port`, `host:port:user:pass`, `user:pass@host:port`,
hoặc thêm `http://`, `https://`, `socks5://` ở đầu. Sau đó chọn proxy và chia đều cho các browser.
Muốn đặt cho vài tài khoản thì chọn chúng ở trang **Browser** rồi dùng ô **Proxy**.

- Browser nhận proxy lúc bật lên. Đang mở thì đóng rồi mở lại.
- Proxy chạy qua một cổng trung chuyển của backend. Tắt backend thì browser có proxy mất mạng cho tới khi bật lại,
  không tự quay về IP của máy chủ.
- Nút **Kiểm tra** gọi `https://api.ipify.org` qua proxy để xem IP, rồi hỏi `https://ipwho.is` múi giờ của IP đó
  (tắt bằng `GEO_LOOKUP_URL=off`). Đổi trang khác bằng `IP_CHECK_URL` trong `.env`.
- Địa chỉ `localhost` luôn đi thẳng, không qua proxy.

### Proxy xoay theo key

Dán key (hoặc cả link `changeProxy.php?key=...`) vào ô **Key proxy xoay**, hệ thống lấy ngay một proxy. Sau đó đặt
proxy này cho browser như proxy thường. Trước mỗi lần mở browser hoặc chạy script:

- Gọi API đổi IP một lần cho cả đợt, mọi browser trong đợt dùng chung IP mới.
- Giữ IP cũ khi chưa tới giờ đổi (API báo "Bạn cần đợi thêm ...s"), khi API lỗi, hoặc khi còn browser đang mở
  bằng IP đó (đổi lúc ấy thì browser đang chạy bị mất mạng giữa chừng).
- Muốn mỗi browser một IP riêng thì cần số key bằng số browser chạy cùng lúc.
- Key nhập trần sẽ ghép vào `ROTATE_API_URL` (mặc định `http://api.proxyfb.com/api/changeProxy.php?key=`).

## Google và Facebook

Lúc thêm tài khoản phải chọn **Google** hoặc **Facebook**. Cùng một email có thể có ở cả hai loại. Tài khoản nhập
trước đó hiện là *Chưa phân loại*: chọn chúng rồi dùng ô **Đặt loại**. Trang **Browser** lọc được theo loại.

- **Đăng nhập** (từng dòng, hoặc chọn nhiều rồi bấm **Đăng nhập N tài khoản**):
  - Bật browser, vào trang đăng nhập của Google hoặc Facebook, gõ tên và mật khẩu như người rồi chờ kết quả.
  - Chạy như một lượt script, xem log ở trang **Script**.
  - Mỗi lần chạy 2 tài khoản cùng lúc (đổi bằng `LOGIN_CONCURRENCY`).
- **Kết quả** hiện ở cột **Đăng nhập**:
  - *Đã đăng nhập*: browser đóng lại, cookie được lưu.
  - *Cần xác minh*: gặp mã 2 bước, checkpoint hoặc captcha. Browser để mở, mở **Xem màn hình** làm tay.
    Hệ thống không tự vượt qua các bước này.
- **Captcha của Google**: hệ thống không tự giải mà dừng lại chờ người giải, giải xong thì đăng nhập tiếp:
  - Cột **Đăng nhập** hiện *Đang chờ giải captcha*. Bấm **Xem** ở dòng đó để mở đúng cửa sổ browser.
  - Với ô *Tôi không phải người máy*: chỉ cần tick, hệ thống tự bấm **Tiếp theo** rồi nhập mật khẩu.
    Captcha chữ méo thì gõ chữ rồi bấm **Tiếp theo**.
  - Chờ tối đa 5 phút (đổi bằng `CAPTCHA_WAIT_MINUTES` trong `.env`). Hết giờ thì báo *Cần xác minh* và để browser mở.
  - Google hỏi mã 2 bước hay xác nhận trên điện thoại cũng vậy: cột hiện *Đang chờ xác minh*, làm xong trên
    Xem màn hình thì hệ thống tự ghi *Đã đăng nhập*.
  - Browser đang chờ vẫn chiếm một chỗ trong số đăng nhập cùng lúc (`LOGIN_CONCURRENCY`).
  - *Đăng nhập lỗi*: sai mật khẩu, hoặc trang báo lỗi. Thông báo của trang hiện ở dưới.
- **Kiểm tra đăng nhập**: đọc cookie phiên (`c_user` của Facebook, `SID` của Google) trong thư mục profile, không mở
  browser. Cookie còn nghĩa là có phiên, nhưng phía Google hoặc Facebook vẫn có thể đã đăng xuất nó.
- **Fingerprint**: bấm *Fingerprint, Windows* ở cột Browser để xem hệ điều hành, mã fingerprint, múi giờ, và các giá
  trị trang web thấy được (CPU, RAM, màn hình, User-Agent, card đồ họa) ghi lại ở lần đăng nhập gần nhất.
- **Giả lập canvas đã tắt** (`--disable-spoofing=canvas`):
  - Ở bản 150, phần này làm sập tab Facebook (SIGSEGV) khoảng một nửa số lần, kể cả khi mở bằng tay.
  - Đo thử cũng không thấy nó làm canvas khác nhau giữa các profile.

## Script

Trang **Script**: viết script JavaScript, lưu lại, chọn tài khoản rồi bấm **Chạy**. Với mỗi tài khoản, hệ thống
đổi IP proxy xoay (nếu có), bật browser với cổng điều khiển chỉ nghe trên 127.0.0.1, chạy script trong một tiến
trình riêng bằng [Patchright](https://github.com/Kaliiiiiiiiii-Vinyzu/patchright) (Playwright đã vá dấu vết
tự động hóa), xong thì đóng browser bằng SIGINT để giữ cookie.

Trong script có sẵn:

| Tên | Là gì |
|---|---|
| `page`, `context` | Trang và phiên của browser, dùng như Playwright |
| `account` | `{ username, password, note }` của tài khoản đang chạy |
| `log(...)` | Ghi log, xem ở bảng kết quả |
| `sleep(ms)`, `rand(min, max)` | Nghỉ, số ngẫu nhiên |
| `notify(text)` | Báo trạng thái giữa chừng, ví dụ đang chờ làm tay. Với đăng nhập thì hiện ở cột Đăng nhập |

- Script chạy với quyền của máy chủ (đọc được file, gọi mạng). Chỉ dùng script bạn tự viết hoặc đã đọc kỹ.
  Script không thấy được `.env` hay `SECRET_KEY`.
- Browser đang mở thì tài khoản đó bị bỏ qua: đóng lại rồi chạy.
- Hệ thống không tự giải captcha.
- Nên dùng `page.goto(url, { waitUntil: 'domcontentloaded' })` khi đi qua proxy chậm.

## Nhật ký và bộ lọc

Mỗi browser có nhật ký riêng: mở, đóng, đăng nhập, chạy script, kèm kết quả và log từng dòng.
Bấm **Nhật ký** ở cột **Lượt chạy** để xem. Nhật ký bắt đầu ghi từ bản này, các lần chạy trước đó không có.

### Trang Nhật ký

Trang **Nhật ký** gom nhật ký của mọi browser vào một bảng, mới nhất trước:

- Mỗi dòng cho biết lúc nào, tài khoản nào, browser nào (Fingerprint hay Chrome, hệ điều hành giả lập, proxy và IP
  lúc chạy), việc gì (script nào, đăng nhập, mở, đóng), thành công hay thất bại, chạy trong bao lâu, thông báo lỗi.
  Bấm **Xem log** để xem log từng dòng của lần chạy đó.
- Lọc theo ngày (*Hôm nay*, *Hôm qua*, *7 ngày*, *30 ngày* hoặc chọn từ ngày đến ngày, tính theo giờ máy đang xem),
  theo việc, script, trạng thái, trình duyệt, và tìm theo tài khoản hoặc nội dung thông báo.
- **Xuất JSON** tải về mọi dòng khớp bộ lọc (tối đa 50.000 dòng), kèm log từng dòng.
- Thông tin browser và proxy được lưu cùng dòng nhật ký từ bản này. Dòng cũ hơn lấy tài khoản và trình duyệt hiện tại,
  không có proxy.

Bộ lọc ở trang **Browser**:

- Lượt chạy tính riêng cho từng script: một tài khoản chạy nhiều script thì mỗi script có số lần và lần xong riêng.
- **Tính lượt chạy theo**: chọn script A thì cột Lượt chạy, bộ lọc *Chạy xong*, *Lần chạy gần nhất* và cách sắp xếp
  đều chỉ tính các lần chạy script A. *Mọi script* liệt kê từng script trong cột Lượt chạy, không tính đăng nhập.
- **Chạy xong**: ví dụ *Từ 4 giờ trước* là các tài khoản đã chạy xong script, lần xong gần nhất cách đây ít nhất 4 giờ.
  *Từ 4 giờ trước, hoặc chưa xong* thêm cả tài khoản chưa chạy xong lần nào.
- **Sắp xếp** *Chạy ít lần nhất* (mọi lần chạy) hoặc *Xong ít lần nhất* (chỉ lần xong), rồi bấm **Chọn 5 tài khoản đầu danh sách** để lấy 5 tài khoản ít chạy nhất.
- **Lần chạy gần nhất**, **Đăng nhập**, **Browser** và ô tìm kiếm.

**Lọc nhanh**: chỉnh bộ lọc xong bấm **Lưu bộ lọc đang dùng** và đặt tên, ví dụ "Nuôi A sau 4 giờ".
Bấm tên đó là áp dụng ngay toàn bộ bộ lọc. Lưu trùng tên thì ghi đè, bấm × để xóa.
Bộ lọc nhanh lưu ở MongoDB (collection `presets`) nên mở từ máy nào cũng thấy.

Bộ lọc đang dùng được nhớ trong trình duyệt. Một lần chạy được tính khi script đã thật sự bắt đầu; bị dừng lúc còn chờ thì không tính.

Nút **Xem** ở dòng browser đang mở: mở trang Xem màn hình và đưa cửa sổ browser đó lên trước.

## Chiến dịch

Trang **Chiến dịch** chạy một script cho tới khi đủ số lần thành công mong muốn:

1. Chọn script, nhập **Số lần thành công cần đạt** (ví dụ 30) và **Số browser mỗi lượt**.
2. Chọn bộ lọc: bộ lọc đang dùng ở trang Browser, hoặc một bộ lọc nhanh. Trang báo lúc này có bao nhiêu tài khoản khớp.
3. Bấm **Bắt đầu**. Mỗi lượt, hệ thống lọc lại tài khoản theo bộ lọc, lấy tối đa N tài khoản đầu danh sách
   (N là số browser mỗi lượt, không quá số lần thành công còn thiếu), đặt proxy theo chế độ đã chọn,
   chạy script cùng lúc rồi đóng browser.
4. Chưa đủ số lần thành công thì sang lượt sau. Dừng khi đủ, khi hết tài khoản khớp bộ lọc, hoặc khi bấm **Dừng**.

- **Proxy mỗi lượt**:
  - *Proxy xoay*: đầu mỗi lượt gọi API của các key đã chọn để lấy IP mới, rồi gán lại toàn bộ browser của lượt
    cho các key đó (nhiều key thì chia đều). Chưa tới giờ đổi thì dùng lại IP cũ. Mỗi lượt ghi lại IP đã dùng.
  - *Gán proxy cho tài khoản chưa có*: chia đều mọi proxy cho tài khoản chưa có, tài khoản đã có giữ nguyên.
  - *Giữ nguyên proxy đã gán*.
- Một tài khoản chỉ được thử một lần trong một chiến dịch.
- Tài khoản không thành công được đánh dấu **Cần làm tay** (thấy ở trang Chiến dịch và ở bảng Browser,
  lọc được bằng ô **Làm tay**). Mở browser, bấm **Xem** để làm tay, xong bấm **Đã xử lý**.
- Browser được đóng sau mỗi tài khoản, kể cả khi script xin để mở, để không chiếm chỗ của lượt sau. Ngoại lệ:
  bật **Để browser của tài khoản cần làm tay mở sẵn** thì tài khoản không thành công được để mở, giữ nguyên trang
  đang làm dở và IP, tối đa `MAX_OPEN` trừ số browser mỗi lượt. Ở chế độ proxy xoay, key đang có browser để mở
  không đổi IP cho tới khi đóng browser đó.
- Đóng rồi mở lại browser vẫn còn các tab đang làm dở và cookie phiên (hệ thống bật *Tiếp tục từ chỗ đã dừng* cho
  mọi profile). Danh sách **Cần làm tay** ghi IP lúc chạy, và báo khi proxy đã đổi sang IP khác: mở lại bằng IP khác
  thì Google hay Facebook có thể hỏi xác minh lại. Bấm **Mở** ở tài khoản cần làm tay không đổi IP proxy xoay.
- Số browser mỗi lượt không vượt `MAX_OPEN` trong `.env`. Muốn 30 browser cùng lúc thì đặt `MAX_OPEN=30`,
  nhưng mỗi browser cần khoảng 170 MB RAM trở lên.
- Mỗi lần chỉ chạy một chiến dịch. Backend khởi động lại giữa chừng thì chiến dịch bị ngắt, chạy lại từ đầu.
- Browser trong lượt được bật lần lượt, cách nhau 1,5 giây, để máy không bị dồn tải.
- Lỗi xảy ra trước khi script chạy (chưa có màn hình ảo, proxy chưa có IP, browser không mở được) là lỗi của máy,
  không phải của tài khoản: tài khoản không bị đánh dấu **Cần làm tay** và được thử lại ở lượt sau (tối đa 2 lần).
- Chiến dịch tự dừng với trạng thái **Lỗi** khi:
  - chưa có màn hình ảo lúc bắt đầu một lượt;
  - cả lượt không bật được browser nào;
  - cả lượt (từ 2 tài khoản) lỗi cùng một thông báo, thường là do script sai. Dừng để không đánh dấu thêm tài khoản.

### Lịch chạy

Trang **Lịch chạy** chạy lại một chiến dịch đã có vào giờ đặt sẵn:

1. Ở trang **Chiến dịch**, điền cấu hình rồi bấm **Tạo chiến dịch để đặt lịch** (lưu mà chưa chạy, chuyển sang
   trang Lịch chạy và chọn sẵn chiến dịch đó). Chiến dịch đã có thì bấm **Đặt lịch** ở phần chi tiết của nó.
   Nút **Chạy ngay** / **Chạy lại** chạy chiến dịch đó với đúng cấu hình cũ.
2. Ở trang **Lịch chạy**, chọn chiến dịch đó, chọn ngày giờ, chọn **Một lần** hoặc **Hằng ngày**, bấm **Đặt lịch**.
3. Tới giờ, hệ thống chạy một chiến dịch mới với đúng cấu hình của chiến dịch đã chọn: script, bộ lọc, số lần thành
   công, số browser mỗi lượt, chế độ proxy. Chiến dịch này hiện ở trang Chiến dịch với nhãn **Theo lịch**.

- Script được lấy bản mới nhất lúc chạy. Bộ lọc là bộ lọc đã dùng khi tạo chiến dịch gốc.
- Mỗi lần chỉ chạy một chiến dịch. Tới giờ mà chiến dịch khác đang chạy thì lịch chờ nó xong.
  Trễ quá 1 giờ thì bỏ lần đó và ghi **Lỡ lịch**. Lịch hằng ngày vẫn chạy tiếp vào ngày sau.
- Backend tắt lúc tới giờ: bật lại trong vòng 1 giờ thì chạy ngay, trễ hơn thì ghi Lỡ lịch.
- Giờ tính theo giờ của máy chủ. Lịch lưu ở MongoDB, collection `schedules`.
- **Tạm tắt** giữ lịch lại nhưng không chạy. Lịch một lần chạy xong thì tự tắt.

## Giám sát

Trang **Giám sát** cho biết CPU, RAM, ổ đĩa, mức dùng của từng browser và ước tính còn mở thêm được mấy browser.
Biểu đồ giữ một giờ gần nhất trong bộ nhớ, khởi động lại backend thì đo lại từ đầu.

## Dữ liệu nằm ở đâu

| Thứ | Chỗ lưu |
| --- | --- |
| Tài khoản, mật khẩu (đã mã hóa) | MongoDB, collection `accounts` |
| Browser của từng tài khoản: thư mục, lần mở cuối, số lần mở | MongoDB, collection `profiles` |
| Nhật ký từng browser | MongoDB, collection `activities` |
| Chiến dịch | MongoDB, collection `campaigns` |
| Lịch chạy chiến dịch | MongoDB, collection `schedules` |
| Cookie, phiên đăng nhập, lịch sử của Chrome | `data/profiles/<mã>/` trên đĩa |

- Sao lưu thì cần cả ba: MongoDB, `data/profiles` và `.env`. Mất `SECRET_KEY` trong `.env` là không đọc lại được mật khẩu.
- Cookie trong `data/profiles` không được mã hóa riêng. Ai đọc được thư mục này là dùng được phiên đăng nhập.
- Giao diện không có đăng nhập. Đừng mở cổng 4000 ra mạng ngoài.

## Tùy chỉnh trong `.env`

- `MAX_OPEN`: số browser mở cùng lúc, mặc định 8. Mỗi Chrome tốn khoảng 300-500 MB RAM.
- `CHROME_PATH`, `PROFILES_DIR`: đổi Chrome hoặc chỗ lưu profile.

## Phát triển

- `server/`: backend Express, chạy thẳng TypeScript bằng Node. `web/`: giao diện React. `screen/`: màn hình ảo.
- `npm run dev:server` và `npm run dev:web` (http://localhost:5173) chạy ở hai terminal.
- `npm test`, `npm run typecheck`.
