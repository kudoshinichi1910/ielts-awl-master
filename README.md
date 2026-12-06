# AWL Mastery — IELTS 7.0 Command Center

Ứng dụng web học từ vựng học thuật **Academic Word List (570 từ)** kết hợp **Spaced Repetition (SM-2)**, **Daily Tracker (3 từ/ngày)**, **AI Practice Lab (Gemini 4 Hydrogen)**, **Lộ trình IELTS 7.0+ (từ Google Docs & Google Calendar)** và **Kho tài liệu / Đề thi IELTS**.

## Tính năng chính
1. **Flashcard Studio 3D + SM-2 Spaced Repetition**: Học 570 từ AWL (10 Sublist) từ bộ Anki CSV chuẩn với phiên âm IPA, phát âm UK/US, họ từ (Word Family), ví dụ song ngữ, ghi chú cá nhân và thuật toán SM-2 (`Again / Hard / Good / Easy`).
2. **Thông báo & Nhắc ôn tập thông minh**: Web Notifications API + âm báo + bảng nhắc nhở theo lịch ôn SRS và khung giờ `Deep Work Block 3` đồng bộ từ Google Calendar.
3. **Daily Tracker (3 từ mới/ngày)**: Vòng tròn tiến độ hằng ngày, Streak, Heatmap 12 tuần, biểu đồ 30 ngày, tra cứu kho 570 từ + thêm từ mới + xuất CSV cho Google Sheets / đồng bộ qua `gsheets` CLI.
4. **AI Practice Lab (Gemini 4 Hydrogen)**: Tự động tạo bộ 6 câu hỏi ứng dụng IELTS ngay sau khi học xong 3 từ (`Context Cloze`, `IELTS Paraphrase Match`, `Word Family`, `Writing Task 2 Mini-Challenge`) kèm chấm câu & sửa bài lên Band 7.5+. Hoạt động ngay lập tức với **Smart Quiz Offline** kể cả khi chưa nhập `GEMINI_API_KEY`.
5. **Mục tiêu & Lộ trình IELTS 7.0+**: Chia nhỏ từ tài liệu lộ trình 11 tháng (4 giai đoạn, 45 tuần), theo dõi Band Score (L 7.5 / R 7.5 / W 6.5 / S 6.5), tính tốc độ học AWL (570 ÷ 3 = 190 ngày) và **Keyword Conversion Table** cho IELTS Reading.
6. **Kho tài liệu & Đề thi IELTS**: Tổng hợp trực tiếp từ Google Drive, 7 khóa học IELTS Fighter (518+ liên kết), Ngân hàng 399 Đề IELTS Reading PDF, EAP Foundation & các trang thi thử IELTS uy tín, kèm **Chrome Bookmarks ("English") Importer**.

## Cách chạy
```bash
cd /Users/trannhan_kai/Documents/testing-folder/ielts-awl-master
chmod +x start.sh
./start.sh
```
Sau đó mở trình duyệt tại: **http://127.0.0.1:8088**
