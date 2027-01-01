# 세션 작곡기

여러 악기 세션(트랙)을 쌓아 곡을 만드는 윈도우 프로그램입니다.

## 기능
- 악기 128종과 드럼 세트 8종, 한 곡에 세션 16개(드럼은 하나)
- 피아노 롤 편집, 세기 조절, 반복 구간, 실행 취소
- 세션별 음량·좌우·울림·음소거(M)·솔로(S)
- 곡 저장(`.scomp`), WAV·MIDI 내보내기
- 샘플 곡 6곡(팝, 일렉트로닉, 재즈, 민요, 관현악, 실내악)
- 자동 업데이트: 새 버전을 뒤에서 내려받고, 바로 다시 시작하거나 끌 때 설치

## 설치
[릴리스](https://github.com/boyinblue/session-composer/releases/latest)에서 `SessionComposer-Setup-*.exe`를 받아 실행합니다.
코드 서명이 없어 윈도우가 경고를 띄울 수 있습니다.

## 단축키
| 키 | 동작 |
|---|---|
| Space / Home / L | 재생·정지 / 처음으로 / 반복 |
| Ctrl+C, X, V, D | 복사, 잘라내기, 재생 위치에 붙여넣기, 바로 뒤에 이어 붙이기 |
| 방향키, Shift+위아래 | 고른 음 옮기기, 한 옥타브 옮기기 |
| Ctrl+Z / Ctrl+Y | 실행 취소 / 다시 실행 |
| Ctrl+휠 | 확대·축소 |

눈금자를 클릭하면 재생 위치가 옮겨지고, 끌면 반복 구간이 정해집니다.

## 개발
- `npm start` 실행, `npm test` 계산·음원 시험, `npm run test:app` 실제 창 시험, `npm run dist` 설치 파일 만들기

### 새 버전 내기
1. `package.json`의 `version`을 올리고 `npm test`, `npm run test:app`을 통과시킨다.
2. `npm run dist`로 `release/`에 설치 파일을 만든다. 폴더 경로가 길면 실패하므로 짧은 경로에서 한다.
3. 같은 버전의 세 파일을 한 릴리스에 올린다. `latest.yml`이 없으면 업데이트가 동작하지 않는다.

   `gh release create v0.2.0 release/SessionComposer-Setup-0.2.0.exe release/SessionComposer-Setup-0.2.0.exe.blockmap release/latest.yml`

## 라이선스
음원 MuseScore_General(MIT)과 spessasynth(Apache-2.0)의 고지는 `public/soundfont/LICENSE.md`, `public/licenses/`에 있습니다.
