# Caro XP

Game caro 15×15, backend Python và frontend HTML/CSS/JavaScript, mở trong cửa sổ desktop bằng pywebview. Khi khởi chạy, cửa sổ có kích thước khoảng 700×632. App không tự đổi kích thước cửa sổ khi chuyển màn: người chơi phóng to, thu nhỏ hay để full-screen thế nào thì giữ nguyên như vậy. Ngoại lệ duy nhất: mở “Luật chơi chi tiết” sẽ nới chiều cao cửa sổ vừa đủ để đọc hết, không phải cuộn (trong giới hạn màn hình), gập lại thì cửa sổ về kích thước và vị trí cũ; khi full-screen thì không đổi gì. Màn chơi là một màn hình XP riêng thay cho menu, lấp đầy cửa sổ hiện tại, và bàn cờ (15×15 hoặc 3×3) tự co giãn cho vừa. Có PVP cùng máy và PVE với Minimax; trong PVE có thể chọn thêm bàn 3×3 (đủ 3 quân liên tiếp là thắng, mức Khó duyệt toàn bộ cây trò chơi) bàn 15×15 giữ nguyên luật. Khi bấm “Đấu trí với máy”, người chơi chọn kích thước bàn (bước 1), độ khó (bước 2), có thể quay lại từng bước, rồi xác nhận trong một dialog trước khi vào ván. Mỗi ván bắt đầu sau dialog đếm ngược 3 → 2 → 1; bấm “Ván mới” (hoặc đổi bàn giữa ván) sẽ hỏi xác nhận trước; bàn 3×3 mang thẻ “Khuyên dùng” và là lựa chọn mặc định ở bước 1; nút ⚙ Cài đặt trên thanh tiêu đề cho bật/tắt độ trễ của máy (mặc định bật: máy “suy nghĩ” ít nhất khoảng 1,1–1,6 giây mỗi nước để dễ theo dõi, tắt thì đi ngay khi tính xong); LLM là kết nối tùy chọn, chưa cần API key để chơi.

## Chạy ứng dụng desktop

Yêu cầu Python 3.10+. Trong thư mục dự án:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python desktop.py
```

Trên macOS, sau khi cài xong có thể nhấp đúp **Caro XP.command**. Môi trường `.venv` đã được tạo và cài thư viện trên máy hiện tại.

Trên Windows, dùng `.venv\Scripts\python` thay cho `.venv/bin/python`; cần WebView2 Runtime. Linux cần một backend GUI, ví dụ cài `pywebview[qt]`. Xem [hướng dẫn cài đặt pywebview](https://pywebview.flowrl.com/guide/installation.html).

Launcher tự mở server trên một cổng trống ở `127.0.0.1`; đóng cửa sổ sẽ dừng server. Giao diện chỉ có cửa sổ Caro XP, không có nền desktop hay taskbar giả. Nếu muốn kiểm tra bằng trình duyệt:

```bash
python3 app.py
```

Mở http://127.0.0.1:8000. Đổi cổng bằng `CARO_PORT=8080 python3 app.py`. Không cần thư viện ngoài để chạy bản trình duyệt hoặc kiểm thử backend.

## Luật chơi

- PVP: hai người thay phiên trên cùng máy. PVE: người cầm X, máy cầm O.
- Mỗi ván đều bốc ngẫu nhiên bên đi trước, kể cả máy.
- **Đúng 5 quân liên tiếp** ngang, dọc hoặc chéo là thắng, không xét chặn hai đầu.
- Nối thành chuỗi **6 quân trở lên không thắng** theo hướng đó. Nếu đồng thời tạo đúng 5 theo hướng khác thì vẫn thắng.
- Bàn đầy 225 ô mà không có chuỗi thắng thì hòa. Nước cuối tạo chuỗi thắng được tính thắng trước khi xét hòa.
- Nhấp chuột để đặt quân; hỗ trợ phím mũi tên và Enter. Ô vàng là nước vừa đánh, ô xanh là chuỗi thắng. Kết quả ván cờ hiển thị trên bảng trạng thái.

## Giải thích Minimax (bàn 3×3)

Trong ván PVE 3×3 có nút **Giải thích nước đi** ở thanh công cụ. Hộp thoại có hai tab:

- **Nước vừa rồi của AI**: bàn cờ ngay trước khi AI đánh, mỗi ô trống ghi điểm Minimax, kết quả dự kiến (O thắng / Hòa / O thua; ở mức Dễ và Vừa là “Chưa rõ” nếu chưa thấy kết quả trong tầm nhìn), ô AI chọn, các ô đồng điểm cao nhất và số nút của cây Minimax đầy đủ (không dùng bộ nhớ đệm; từ bàn trống là 549.946 nút, khớp với `experiments/tictactoe.py`).
- **Cây Minimax mẫu**: cây 16 nút từ bàn trống, đánh dấu MAX (O) / MIN (X), nhánh được chọn và nhánh bị loại. Giá trị là kết quả Minimax thật; các nhánh không vẽ chỉ được đếm lại. API: `GET /api/game/<id>/explain` và `GET /api/tree`.

## AI và LLM

AI ưu tiên thắng ngay, rồi chặn nước thắng ngay của người chơi. Sau đó tìm kiếm Minimax cắt tỉa alpha–beta, tăng dần độ sâu đến tối đa 4 lượt và giới hạn khoảng 1,5 giây cho phần tìm kiếm. Kiểm tra chiến thuật và xếp hạng ban đầu nằm ngoài khoảng thời gian này. Chỉ xét các ô trống gần quân đã đặt (bán kính 2), giới hạn số nhánh và đánh giá các mẫu trên hàng, cột, đường chéo. Do đó đây là AI tìm kiếm có giới hạn, **không có bảo đảm bất bại**.

Luồng kết hợp: **Minimax xếp hạng → LLM chọn giữa các ứng viên có cùng điểm tốt nhất → Python kiểm tra → đặt quân**. Nếu chỉ có một nước tốt nhất thì bỏ qua lời gọi LLM. Khi chưa cấu hình, mất kết nối, JSON sai hoặc nước không thuộc nhóm cho phép, AI dùng nước tốt nhất của Minimax. Cả một lượt 15×15 (tìm kiếm Minimax + gọi LLM) bị giới hạn **4 giây**: LLM chỉ được dùng phần thời gian còn lại sau khi tìm kiếm, nếu còn dưới 0,75 giây thì bỏ qua, và quá hạn thì dùng ngay nước Minimax. Thời gian tìm kiếm (và thời gian LLM nếu có) của lượt vừa rồi được ghi riêng ở thanh bên, không tính độ trễ giả lập. Không giả lập phản hồi LLM khi chưa kết nối.

### Cấu hình Claude Anthropic trên máy

Ứng dụng tự đọc file [`.env`](.env) trong thư mục dự án khi khởi động. File này nằm trong `.gitignore`, nên API key không được đưa vào Git. File `.env.example` là mẫu có thể sao chép lại.

1. Mở `.env` bằng trình soạn thảo văn bản.
2. Điền key vào dòng `ANTHROPIC_API_KEY=...`.
3. Giữ `CARO_LLM_PROVIDER=anthropic`. Để trống `CARO_LLM_MODEL` để dùng model mặc định, hoặc điền ID model Claude mà tài khoản của bạn được phép dùng.
4. Đóng và mở lại Caro XP, rồi bật **⚙ Cài đặt → Dùng Claude (LLM) cho bàn 15×15** (mặc định tắt nên app luôn chạy offline) và bắt đầu ván mới. Khi không có key, AI vẫn chơi offline bằng Minimax.

Backend gọi [Anthropic Messages API](https://platform.claude.com/docs/en/api/messages/create) bằng header `x-api-key` và `anthropic-version`. Model mặc định là `claude-haiku-4-5-20251001`, theo [danh sách model Anthropic](https://platform.claude.com/docs/en/models/overview). Chỉ backend Python đọc key; API trạng thái không trả về key. Key không được lưu trong HTML/JavaScript hay localStorage.

Biến môi trường của hệ điều hành có cùng tên được ưu tiên hơn giá trị trong `.env`. Backend vẫn hỗ trợ `CARO_LLM_PROVIDER=openai` cùng `CARO_LLM_BASE_URL`, `CARO_LLM_MODEL`, `CARO_LLM_API_KEY` cho API tương thích OpenAI. Cấu hình được đọc khi khởi động, nên cần mở lại app sau khi sửa file. Khi Anthropic báo key sai, thiếu quyền, model không tồn tại hoặc giới hạn lượt gọi, game thông báo lý do và dùng Minimax. Chưa có kiểm thử bằng key thật.

Ván đấu giữ trong bộ nhớ, tối đa 128 ván; đóng ứng dụng sẽ mất dữ liệu này. LLM chỉ được gọi trong ván PVE khi có nhiều ứng viên cùng điểm Minimax tốt nhất.

## Màn hình hẹp

Ở cửa sổ hẹp (ví dụ 360 px) ô của bàn 15×15 chỉ còn khoảng 16 px. Khi đó nút **Phóng to bàn** xuất hiện ở thanh công cụ: ô lớn lên 34 px và bàn cuộn được trong khung. Nút ẩn khi cửa sổ đủ rộng. Bàn 3×3 luôn có ô tối thiểu 48 px.

## Kiểm thử

```bash
python3 -m unittest discover -s tests -v
```

Bao gồm luật đúng 5/chặn hai đầu/chuỗi 6, hòa với bàn đầy thực tế, thắng ở ô cuối, random lượt đầu, các tình huống AI thắng/chặn/tạo hai mối đe dọa, hết thời gian tìm kiếm, kiểm tra lựa chọn LLM, fallback, nước trùng và API HTTP thực. Kiểm thử HTTP cần quyền mở cổng localhost. Các kiểm thử LLM dùng phản hồi giả lập; chưa kiểm chứng chất lượng với model thật.

## Cấu trúc

- `desktop.py`: cửa sổ desktop và vòng đời server.
- `app.py`: API, khóa theo ván, kiểm tra lượt/phiên bản bàn cờ, điều phối AI.
- `caro/engine.py`: luật chính xác 5 và thuật toán Minimax.
- `caro/llm.py`: adapter LLM và kiểm tra tọa độ.
- `web/`: giao diện XP, dialog ván đấu, cài đặt và thao tác bàn phím.
- `tests/test_game.py`: kiểm thử luật, AI, adapter và API.
- `DESIGN.md`: các quyết định giao diện.

Ứng dụng phục vụ chơi local, chưa có phòng online, lưu lịch sử lâu dài hay gói cài đặt độc lập kèm Python.
