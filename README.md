# 24시간 원형 생활계획표 (PWA)

빌드나 라이브러리 없이 정적 파일만으로 동작합니다.

## 실행
- 로컬: `python3 -m http.server 8000` 실행 후 http://localhost:8000
- 홈 화면 추가·알림을 쓰려면 HTTPS 호스팅이 필요합니다 (GitHub Pages, Netlify, Cloudflare Pages 등에 폴더째 업로드).

## 파일
- index.html / style.css / app.js : 앱 본체
- sw.js : 오프라인 캐시, 알림 클릭 처리
- manifest.webmanifest, icons/ : 홈 화면 설치용

## 데이터
localStorage(`cp24:` 접두어)에 날짜별로 저장됩니다. 설정 → 백업에서 JSON으로 내보내거나 불러올 수 있습니다.
