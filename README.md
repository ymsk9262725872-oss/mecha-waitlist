# 메챠읽어보라멜레온 대기소

Vite + React + Supabase 기반의 QR 접속형 단일 대기열 웹앱입니다.

## 배포 전에 알아둘 점
- 이 압축 파일은 배포용 소스 코드입니다. 아직 공개 인터넷 주소나 QR은 생성되지 않았습니다.
- Supabase 프로젝트와 Vercel 배포 계정이 필요합니다.
- 방문객 번호표 발급/취소, 운영진 호출/완료, 인원 제한 변경 기능이 포함되어 있습니다.
- 대기표 번호는 서버 데이터베이스에서 발급되며, 브라우저 간 동기화는 Supabase Realtime을 사용합니다.
- 데모의 이모지 도마뱀은 임시 마스코트입니다. 이전 축제 포스터의 실제 메챠카멜레온 이미지 파일을 받으면 교체할 수 있습니다.

## 1. Supabase 설정
1. https://supabase.com 에서 새 프로젝트를 만듭니다.
2. 왼쪽 SQL Editor를 열고 `supabase/schema.sql` 내용을 전체 붙여넣어 실행합니다.
3. Authentication > Users에서 운영진 계정을 생성합니다.
4. 생성한 사용자의 UUID를 복사합니다.
5. SQL Editor에서 아래를 실행합니다. UUID를 실제 값으로 바꿉니다.

```sql
insert into public.admins(user_id)
values ('여기에-관리자-사용자-UUID');
```

6. Project Settings > API에서 Project URL과 anon/publishable key를 복사합니다.
7. Supabase Realtime 설정에서 `tickets`, `queue_settings` 테이블이 publication에 포함되어 있는지 확인합니다.

## 2. 프로젝트 환경변수
프로젝트 루트의 `.env.example`을 `.env`로 복사하고 값을 채웁니다.

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY
```

anon/publishable key는 브라우저에서 쓰는 공개 키입니다. **service_role/secret key를 절대 입력하거나 공개하지 마세요.**

## 3. 로컬 테스트
Node.js 20 이상 설치 후 프로젝트 폴더에서:

```bash
npm install
npm run dev
```

브라우저에 표시된 주소로 접속합니다. 실제 여러 기기 테스트는 배포 후 하는 것이 편합니다.

## 4. Vercel 배포
1. 프로젝트 파일을 GitHub 저장소에 올립니다.
2. https://vercel.com 에서 Add New > Project로 저장소를 가져옵니다.
3. Framework Preset은 Vite로 설정합니다.
4. Environment Variables에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`를 추가합니다.
5. Deploy를 누릅니다.
6. 발급된 `https://...vercel.app` 주소를 QR 생성 사이트에서 QR로 만들고 부스에 게시합니다.

## 5. 운영 전 필수 확인
- 관리자 계정으로 로그인해 다음 번호 호출/입장 완료/취소/인원 제한 변경을 테스트합니다.
- 방문객 휴대폰 두 대에서 동시에 번호표를 발급해 번호 중복이 없는지 확인합니다.
- Supabase Auth의 공개 가입(Signups)은 끄고, 운영진 계정만 직접 생성합니다.
- 행사 종료 후 Supabase 프로젝트의 데이터를 백업/정리합니다.

## 현재 구현상 참고
- 방문객 취소는 발급 시 브라우저에 저장한 소유 토큰으로 검증합니다. 토큰은 공개 대기 목록과 분리된 비공개 테이블에 저장됩니다.
- 방문객 화면에서 브라우저 로컬 저장소를 사용하므로, 다른 기기에서 본인 번호표를 자동으로 복원하지 않습니다.
- 이 소스는 배포 시작점이며, Supabase/Vercel 계정 생성과 실제 배포는 계정 소유자가 직접 완료해야 합니다.
