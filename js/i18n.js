/* English / Korean switch.
 *
 * The page and the server speak Korean. In English mode every Korean text that
 * reaches the page (markup, live progress, server messages, dialogs) is looked
 * up here as it appears; the original is kept, so switching back is instant.
 * New Korean text needs an entry in WORDS, or a pattern in RULES if it holds
 * numbers or names. Loaded in <head>, before the page is drawn.
 */
(() => {
  const WORDS = {
    // the shared page (js/shared.js) and its review (js/review.js)
    "시작 시간": "Start time",
    "종료 시간": "End time",
    "영상에서의 시간입니다": "Time in the video",
    "유튜브 영상에서의 시간입니다": "Time in the YouTube video",
    "누적 점수": "Running score",
    "쿼터별 점수": "Score by quarter",
    "쿼터가 끝난 시점의 점수판 점수로, 경기 시작부터 누적된 점수입니다": "The scoreboard when the quarter ended: the cumulative score thus far",
    "각 쿼터에서만 나온 득점으로, 영상 분석에서 찾은 값입니다": "Points scored in that quarter alone, as found by the video analysis",
    "공유 페이지의 경기": "Games on the shared page",
    "대회 이름": "Tournament",
    "날짜": "Date",
    "팀 1": "Team 1",
    "팀 2": "Team 2",
    "공유한 경기가 없습니다.": "No games shared.",
    "대회 이름과 팀 이름을 모두 적으세요": "Enter the tournament and both team names",
    "두 팀의 이름이 같습니다": "Both teams have the same name",
    "날짜를 확인하세요": "Check the date",
    "저장했지만 공유 페이지 파일을 새로 만들지 못했습니다": "Saved, but the shared page's files could not be made anew",
    "저장했습니다. 공유 페이지를 새로 고치면 보입니다": "Saved. Reload the shared page to see it",
    "저장했습니다. 다음 게시부터 보입니다": "Saved. It shows from the next publish on",
    "영상 요청": "Video requests",
    "YouTube 링크": "YouTube link",
    "시작 0:00:00": "Start 0:00:00",
    "끝 0:00:00": "End 0:00:00",
    "경기 시작 시간": "When the game starts",
    "경기 끝 시간": "When the game ends",
    "요청": "Request",
    "한 영상에 여러 경기가 있으면 경기의 시작과 끝 시간을 넣으세요. 승인되면 순서대로 분석합니다.": "If a video holds several games, enter when the game starts and ends. Approved videos are analyzed in turn.",
    "승인 대기": "Waiting for approval",
    "거절됨": "Declined",
    "올라옴": "On this page",
    "순서": "Place",
    "보기": "Watch",
    "YouTube 링크가 아닙니다": "This is not a YouTube link",
    "시작과 끝 시간을 확인하세요": "Check the start and end times",
    "이미 이 페이지에 있는 경기입니다": "This game is on this page already",
    "이미 요청된 경기입니다": "This game has been requested already",
    "한 사람이 동시에 3개까지 요청할 수 있습니다": "One person can have 3 requests waiting",
    "이 영상은 찾을 수 없거나 공개되지 않았습니다": "This video does not exist or is private",
    "요청했습니다": "Requested",
    "아직 요청한 영상이 없습니다.": "No videos requested yet.",
    "영상이 4시간보다 깁니다. 경기의 시작과 끝 시간을 넣으세요": "The video is longer than 4 hours. Enter when the game starts and ends",
    "아직 생방송 중입니다. 끝난 뒤에 승인하세요": "Still live. Approve it once it has ended",
    "YouTube에서 이 영상을 읽지 못했습니다": "Could not read this video from YouTube",
    "이미 시작했습니다": "Already started",
    "내려받고 쿼터를 찾는 중": "Downloading and finding the quarters",
    "쿼터를 확인하고 분석을 시작하세요": "Check the quarters and start the analysis",
    "분석이 끝났습니다. 확인한 뒤 게시하세요": "Analysis finished. Check it, then publish",
    "실패했습니다. 다시 승인하면 한 번 더 해봅니다": "Failed. Approve again to retry",
    "순서를 기다리는 중": "Waiting for its turn",
    "디스크에 남은 공간이 적어 새 영상을 받지 않습니다.": "Too little disk space left: no new videos are downloaded.",
    "승인하면 다른 분석이 없을 때 하나씩 내려받습니다.": "Approved videos are downloaded one at a time, when no analysis is running.",
    "요청한 영상이 없습니다.": "No videos requested.",
    "승인됨": "Approved",
    "올스타": "All-Star",
    "주전": "Starter",
    "루키": "Rookie",
    "승인": "Approve",
    "승인 수": "Approvals",
    "반대 수": "Objections",
    "반대": "Object",
    "먼저 로그인하세요": "Sign in first",
    "이 수정은 승인할 수 없습니다": "You cannot vote on this correction",
    "연결되지 않았습니다. 잠시 후 다시 해보세요": "Not connected. Try again in a moment",
    "Google로 로그인": "Sign in with Google",
    "로그인하면 다른 사람의 수정을 승인하고 등급을 올릴 수 있습니다. 보기와 수정은 로그인 없이도 됩니다.": "Signed in, you can approve other people's corrections and move up in rank. Watching and correcting work without it.",
    "이름과 이메일은 다른 방문자에게 보이지 않습니다. 페이지 관리자는 계정 목록에서 이메일을 볼 수 있습니다.": "Other visitors do not see your name or e-mail. The page's owner can see your e-mail in the account list.",
    "반영된 수정": "Accepted corrections",
    "다음 등급": "Next rank",
    "로그아웃": "Sign out",
    "로그인하지 못했습니다. 팝업이 막혀 있는지 확인하세요": "Could not sign in. Check whether popups are blocked",
    "반영한 수정": "Accepted corrections",
    "접기": "Collapse",
    "분석 접기": "Hide analyses",
    "펼치기": "Expand",
    "방문자들이 승인": "approved by visitors",
    "내가 승인": "accepted by you",
    "그 뒤에 다시 고친 곳이라 되돌릴 수 없습니다": "This was changed again since, so it cannot be taken back",
    "공유 페이지에서 온 수정": "Corrections from the shared page",
    "새로 확인": "Check now",
    "공유 목록에 연결하지 못했습니다": "Could not reach the shared list",
    "이 쿼터를 찾지 못했습니다": "This quarter was not found",
    "그 뒤에 이 쿼터를 다시 분석했습니다": "This quarter was analyzed again since",
    "알 수 없는 수정입니다": "Unknown correction",
    "고친 대상이 지금 경기에 없습니다": "What it changes is not in the game now. It may depend on an earlier correction",
    "그 뒤에 직접 고친 곳입니다": "You changed this yourself since",
    "이미 되돌린 수정입니다": "This correction was undone already",
    "검토할 수정이 없습니다.": "No corrections to review.",
    "반영": "Accept",
    "거절": "Reject",
    "장면 보기": "Watch",
    "경기에 반영했습니다": "Added to the game",
    "거절했습니다": "Rejected",
    "반영한 수정이 아직 공유 페이지에 올라가지 않았습니다. 아래의 공유 페이지 업데이트를 누르면 올라갑니다.": "Accepted corrections are not on the shared page yet. They show there once you publish again.",
    "모든 방문자가 지금은 볼 수만 있습니다.": "Visitors can only look right now.",
    "도움": "assist",
    "지금은 수정할 수 없습니다": "Editing is switched off right now",
    "수정이 꺼져 있어 저장하지 못했습니다": "Not saved: editing is switched off",
    "이 브라우저는 이름을 저장하지 못합니다": "This browser cannot keep names",
    "보내지 못한 수정이 너무 많습니다. 인터넷 연결을 확인하세요": "Too many corrections are waiting to be sent. Check your internet connection",
    "검토 전": "Not reviewed",
    "반영됨": "Accepted",
    "반영 안 함": "Not accepted",
    "되돌림": "Undone",
    "적용 안 됨": "No longer fits",
    "플레이 나누기": "Play split",
    "플레이 고치기": "Play corrected",
    "이벤트 추가": "Event added",
    "이벤트 수정": "Event changed",
    "이벤트 삭제": "Event deleted",
    "질문에 답함": "Question answered",
    "아직 보내지 못한 수정이 있습니다. 연결되면 자동으로 보냅니다.": "Some corrections are not sent yet. They are sent by themselves once you are connected.",
    "보내는 중": "Sending",
    "나": "You",
    "방문자": "Visitor",
    "다시 적용": "Apply again",
    "되돌리기": "Undo",
    "아직 수정한 사람이 없습니다.": "Nobody has corrected anything yet.",
    "수정 내역": "Corrections",
    "선수 이름은 이 브라우저에만 저장됩니다. 다른 사람에게 보이지 않고 어디에도 보내지 않습니다.": "Player names are kept in this browser only. Nobody else sees them and they are not sent anywhere.",
    "공유 페이지에서는 볼 수만 있습니다": "This shared page is for viewing only",
    "파일을 불러오지 못했습니다. 페이지를 새로 고쳐 보세요": "Could not load the file. Try reloading the page",
    "이 영상은 여기서 재생할 수 없습니다.": "This video cannot be played here.",
    "경기 전체": "Whole game",
    "아직 분석하지 않았습니다": "Not analyzed yet",
    "이 링크는 더 이상 쓰지 않습니다. 새 링크를 받아 주세요.": "This link is no longer used. Ask for the new one.",
    "이 링크로는 열 수 없습니다. 링크 전체를 복사했는지 확인하세요.": "This link does not work. Check that you copied all of it.",
    "처음 화면으로": "To the main page",
    "← 경기 목록": "← All games",
    "예선": "Group stage", "정규 경기": "Regular season", "8강": "Quarterfinal", "준결승": "Semifinal", "3·4위전": "Third place", "결승": "Final",
    "단계 (선택)": "Stage (optional)", "공유 수정": "Shared corrections", "공유 페이지 업데이트": "Update the shared page",
    "저장하고 올리기": "Save and publish", "공유 페이지에 올렸습니다. 1분쯤 뒤에 보입니다": "Published. It shows in about a minute",
    "공유 페이지가 이미 최신입니다": "The shared page is already up to date",
    "공유 페이지에 올리지 못했습니다. 인터넷 연결을 확인하세요": "Couldn't publish. Check the internet connection",
    "저장하면 공유 페이지에도 올라갑니다. 이 앱에서 고친 이벤트나 반영한 수정은 업데이트를 누르면 올라갑니다.": "Saving also publishes. Events you corrected in this app and corrections you accepted go up when you press Update.",
    "숫자를 누르면 모든 쿼터에서 그 장면들을 볼 수 있습니다. 등번호가 같은 선수는 쿼터를 합쳐 계산합니다.": "Click a number to see its moments in every quarter. Players with the same number are added up over the quarters.",
    "시간을 누르면 영상이 그 순간 조금 전부터 재생됩니다. 선수가 없거나 틀렸으면 여기서 고르세요.": "Click a time to play the video from just before it. If the player is missing or wrong, choose one here.",
    "이 쿼터에 없는 시간입니다. 유튜브 영상의 시간으로 적으세요": "That time isn't in this quarter. Use the time in the YouTube video",
    "이 페이지는 공유 링크로만 열 수 있습니다.": "This page only opens with a shared link.",
    "경기": "Games",
    "누구인지 찾기": "Find out who",
    // player lists
    "선수 명단": "Player lists",
    "이 경기에서 뛴 선수를 한 줄에 한 명씩, 등번호부터 적으세요 (예: 8 홍길동). 이름은 없어도 됩니다. 적어 두면 명단에 없는 번호는 붙지 않습니다.": "Write everyone who played in this game, one per line, number first (for example: 8 Kim). Names are optional. With a list, numbers that are not on it are never used.",
    "분석한 영상에서 읽은 번호로 미리 채웠습니다. 틀린 번호는 지우고 빠진 선수를 더한 뒤 저장하세요.": "Filled in from the numbers read in the analyzed video. Remove wrong numbers, add missing players, then save.",
    "팀 이름": "Team name",
    "다음 분석부터 쓰입니다. 지금 보이는 결과는 바뀌지 않습니다.": "Used from the next analysis on. The results shown now do not change.",
    "입력 안 됨": "Not entered",
    "명단을 저장했습니다 · 다음 분석부터 쓰입니다": "Lists saved · used from the next analysis on",
    "명단을 비웠습니다": "Lists cleared",
    "두 팀의 명단이 필요합니다": "Both teams' lists are needed",
    "등번호는 0-99 숫자로 적어 주세요": "Shirt numbers must be 0-99",
    "같은 팀에 같은 등번호가 두 번 있습니다": "The same number appears twice in one team",
    "명단이 너무 깁니다": "The list is too long",
    "두 팀 모두 5명 이상 적어 주세요": "Write at least 5 players for both teams",
    "이 숫자의 장면 보기": "Show the moments behind this number",
    "시간을 누르면 영상이 그 순간 조금 전부터 재생됩니다. 선수가 틀렸으면 여기서 바꾸세요.": "Click a time to play the video from just before that moment. If the player is wrong, change it here.",
    "어시스트 없음": "No assist",
    "확인 필요": "Please check",
    "공이 골대 근처를 지나갔습니다. 슛이었나요?": "The ball came past the basket. Was it a shot?",
    "슛이 블록된 건가요, 공을 빼앗긴 건가요?": "Was this a blocked shot, or was the ball taken away?",
    "블록된 슛": "Blocked shot",
    "점수판 왼쪽 = Home": "Left of the scoreboard = Home",
    "점수판 왼쪽 = Away": "Left of the scoreboard = Away",
    "득점 장면을 보지 못해 어느 팀의 점수인지 모릅니다. 점수판 왼쪽은 어느 팀인가요?": "The baskets were not seen, so it is unclear whose points these are. Which team is on the left of the scoreboard?",
    "아무 일 아님": "Nothing happened",
    "답을 저장했습니다": "Answer saved",
    "선수 고르기": "Choose player",
    "선수를 지정했습니다": "Player assigned",
    "이 줄에 남은 이벤트가 없습니다.": "No events left in this row.",
    "시간을 누르면 영상이 그 순간 조금 전부터 재생됩니다. 누구인지 알면 선수를 고르세요.": "Click a time to play the video from just before that moment. Once you know who it is, choose the player.",
    "번호를 읽지 못한 선수가 화면에 나온 시간 (여러 선수일 수 있습니다)": "When a player whose number was never read is on screen (may be more than one person)",
    // correcting plays, job list legend
    "상태": "Status",
    "프레임": "Frames",
    "코트 락": "Court lock",
    "분석이 어디까지 왔는지: 대기, 진행 중(%), 완료, 실패": "How far the analysis is: queued, running (%), completed or failed",
    "분석한 영상 프레임 수. 1초가 약 30프레임이라, 18,000f는 10분쯤입니다.": "How many video frames were analysed. A second is about 30 frames, so 18,000f is about 10 minutes.",
    "코트 위치를 얼마나 확신하는지, 영상 전체의 평균입니다. 60% 초과면 양호합니다.": "How sure the app is of where the court is, averaged over the video. Above 60% is good.",
    "이 플레이 고치기": "Correct this play",
    "플레이 고치기 설명": "About correcting plays",
    "시작이나 끝을 옮기면 바로 옆 플레이도 함께 맞춰집니다.": "Moving the start or end also moves the edge of the play next to it.",
    "플레이바이플레이와 박스스코어는 바뀌지 않습니다.": "The play-by-play and box score do not change.",
    "재분석하면 여기서 고친 내용은 사라집니다.": "Re-analyzing the video drops these corrections.",
    "앞 플레이와 합치기": "Join with previous",
    "바로 앞 플레이와 하나로 합칩니다": "Makes one play of this one and the one before it",
    "뒤 플레이와 합치기": "Join with next",
    "바로 뒤 플레이와 하나로 합칩니다": "Makes one play of this one and the one after it",
    "여기서 나누기": "Split here",
    "지금 보고 있는 순간에서 둘로 나눕니다": "Cuts the play in two at the moment you are looking at",
    "플레이 삭제": "Delete play",
    "지금": "Now",
    "지금 보고 있는 순간을 넣습니다": "Fills in the moment you are looking at",
    "공격 팀": "Offence",
    "결과": "Result",
    "슛 없음": "No shot",
    "고친 내용 저장": "Save changes",
    "처음 상태로 되돌리기": "Restore original plays",
    "이 영상의 모든 플레이를 분석 직후 상태로 되돌립니다": "Brings back all plays of this video as the analysis found them",
    "플레이를 고쳤습니다": "Play updated",
    "이 플레이를 목록에서 삭제할까요?": "Remove this play from the list?",
    "이 영상에서 고친 플레이를 모두 분석 직후 상태로 되돌릴까요?": "Undo every play correction in this video and bring back the plays as the analysis found them?",
    // header + new video
    "로컬 듀얼 GPU 농구 분석 · 스탯시트 · 2D 플레이북": "Local dual-GPU basketball analysis · stat sheet · 2D playbook",
    "감지": "Detection",
    "GPU 0 · 감지": "GPU 0 · Detection",
    "대기": "idle",
    "시스템 확인 중…": "Checking system…",
    "새로고침": "Refresh",
    "CPU 모드 (CUDA 없음)": "CPU mode (no CUDA)",
    "CPU 전용": "CPU only",
    "경기 영상 가져오기": "Add a game video",
    "파일 업로드": "Upload a file",
    ".mp4 / .mov 파일을 끌어다 놓거나 클릭": "Drop an .mp4 / .mov file here, or click",
    "45분 1080p 원본 그대로 올려도 됩니다 (청크 업로드, 이어올리기 지원)": "A full 45-minute 1080p original is fine (uploads in chunks and can resume)",
    "YouTube / YouTube Live 주소": "YouTube / YouTube Live address",
    "구간 선택": "Part of the game",
    "전체 경기 (44:50)": "Full game (44:50)",
    "1쿼터": "1st quarter", "2쿼터": "2nd quarter", "3쿼터": "3rd quarter", "4쿼터": "4th quarter",
    "전반": "1st half", "후반": "2nd half",
    "제목 (선택)": "Title (optional)",
    "yt-dlp가 필요한 구간만 잘라서 내려받습니다 (ffmpeg 구간 컷). 정확한 시간(HH:MM:SS)은 아래 “분석 구간”에서 지정하세요.": "Only the part you need is downloaded (yt-dlp + ffmpeg). Set exact times (HH:MM:SS) in the start and end fields below.",
    "분석 시작 (HH:MM:SS)": "Start at (HH:MM:SS)",
    "분석 끝 (HH:MM:SS · 비우면 끝까지)": "End at (HH:MM:SS · empty = to the end)",
    "예: 00:11:00": "e.g. 00:11:00",
    "분석 FPS": "Analysis FPS",
    "원본 그대로 (정확도 최우선)": "Same as the video (most accurate)",
    "15 fps (빠른 프로토타입)": "15 fps (quick try)",
    "10 fps (초안)": "10 fps (rough draft)",
    "정확도 세부 설정": "Accuracy settings",
    "블러 판정 임계값 (라플라시안 분산)": "Blur threshold (Laplacian variance)",
    "샤프도 윈도우 (프레임)": "Sharpness window (frames)",
    "분석 시작": "Start analysis",
    "분석 전에 코트부터 맞추기 (추천)": "Line up the court before the analysis (recommended)",
    // whole game
    "전체 경기입니다 (쿼터별로 나누기)": "This is a full game (split it into quarters)",
    "쿼터와 타임아웃을 찾아 쿼터별로 분석하고 경기 전체 박스스코어를 만듭니다": "Finds the quarters and timeouts, analyzes each quarter and adds up a box score for the game",
    "← 전체 경기로": "← Back to the full game",
    "전체 경기": "Full game", "모든 쿼터 분석": "Analyze all quarters", "남은 쿼터 모두 분석": "Analyze the remaining quarters",
    "쿼터": "Quarter", "시작": "Start", "끝": "End", "뺄 구간 (타임아웃)": "Leave out (timeouts)", "점수판": "Scoreboard", "분석 득점": "Points found",
    "시간을 누르면 그 장면이 보입니다": "Click a time to see that moment",
    "+ 쿼터": "+ Quarter", "경기 전체 박스스코어": "Box score for the whole game",
    "점수판을 읽어 쿼터와 타임아웃을 찾는 중입니다… (몇 분 걸립니다)": "Reading the scoreboard to find the quarters and timeouts… (takes a few minutes)",
    "점수판을 읽을 수 없습니다. 영상을 보며 쿼터마다 시작과 끝 시간을 직접 적어 주세요.": "The scoreboard can't be read. Type in the start and end time of each quarter yourself.",
    "시간을 확인하고 필요하면 고치세요. 그다음 아래에서 코트를 맞추고 분석을 시작하세요.": "Check the times and correct them if needed. Then line up the court below and start the analysis.",
    "타임아웃은 8:39-9:37 처럼 적으세요": "Write timeouts like 8:39-9:37", "시간은 8:39 처럼 적으세요": "Write times like 8:39",
    "쿼터 시간을 저장했습니다": "Quarter times saved", "쿼터를 잘라 내는 중…": "Cutting out the quarters…", "쿼터를 자르는 중입니다": "The quarters are being cut out",
    "마지막 쿼터의 끝 시간을 먼저 줄이세요": "Shorten the last quarter first", "이 쿼터만 분석합니다": "Analyzes only this quarter", "분석": "Analyze",
    "끝 시간은 시작 시간보다 뒤여야 합니다": "The end must be after the start", "쿼터 시간이 서로 겹칩니다": "The quarters overlap",
    "타임아웃은 쿼터 안에 있어야 합니다": "A timeout must lie inside its quarter", "타임아웃을 빼면 남는 영상이 없습니다": "Nothing is left once the timeouts are cut",
    "쿼터를 하나 이상 넣으세요": "Add at least one quarter", "전체 경기는 쿼터별로 분석합니다": "A full game is analyzed quarter by quarter",
    "이미 분석한 쿼터의 시간은 바꿀 수 없습니다 · 그 쿼터 작업을 먼저 삭제하세요": "The times of an analyzed quarter can't change · delete that quarter's job first",
    "이 쿼터": "this quarter", "다른 쿼터": "another quarter",
    // job card
    "분석 중": "Analyzing",
    "지금 분석 중인 작업입니다. 누르면 그 작업을 엽니다": "The analysis that is running now. Click to open it",
    "트랙: 한 사람을 끊김 없이 따라간 한 구간입니다. 가려지거나 화면을 나가면 새 트랙이 되므로 선수 수보다 훨씬 많습니다. 끝에 선수별로 합칩니다": "Track: one stretch of following one person without a break. Being hidden or leaving the picture starts a new one, so there are far more tracks than players. They are joined into players at the end",
    "유효 야투율: 3점슛은 1.5배로 셉니다. (FGM + 0.5 × 3PM) ÷ FGA": "Effective field goal %: a three counts 1.5 times. (FGM + 0.5 × 3PM) ÷ FGA",
    "실질 슛 성공률: 3점슛과 자유투까지 넣어 득점 효율을 봅니다. PTS ÷ (2 × (FGA + 0.44 × FTA))": "True shooting %: scoring efficiency with threes and free throws. PTS ÷ (2 × (FGA + 0.44 × FTA))",
    "코트에 있는 동안 우리 팀 득점에서 상대 팀 득점을 뺀 값입니다": "Points your team scored minus points it gave up while this player was on court",
    "캘리브레이션을 적용해 다시 분석": "Analyze again with the calibration",
    "재분석": "Re-analyze",
    "분석 중단": "Stop analysis",
    "코트 락 설명": "About court lock", "코트 락이란?": "What is court lock?",
    "각 프레임에서 코트 위치를 얼마나 확신하는지 나타냅니다. 선수 위치, 2점/3점 구분, 슛 판정이 여기에 달려 있습니다.": "How sure the app is about where the court is in each frame. Player positions, 2 or 3 points and shot calls depend on it.",
    "60% 초과: 양호": "Above 60%: good", "30–60%: 주의해서 보세요": "30–60%: check with care",
    "30% 이하: 오류가 많을 수 있습니다": "30% or less: expect mistakes",
    "높이려면 노란색·빨간색 구간의 프레임을 캘리브레이션에 추가하고 재분석하세요.": "To raise it, add a calibration frame from a yellow or red part, then re-analyze.",
    "초록 = 코트 락 양호 · 노랑/빨강 = 신뢰도 저하": "Green = court well lined up · yellow/red = less certain",
    "같은 영상을 처음부터 다시 분석합니다": "Analyzes the same video again from the start",
    "이 작업을 삭제합니다": "Deletes this job",
    "분석을 먼저 중단한 뒤 삭제하세요": "Stop the analysis first, then delete it",
    "작업을 삭제했습니다": "Job deleted",
    "팀 · 선수 이름": "Team and player names", "팀 이름 입력": "Type a team name",
    "자동 코트 인식은 설치되어 있지 않아, 직접 찍은 보정 지점을 사용합니다": "Automatic court detection isn't installed; using your calibration points instead",
    "자동 코트 인식은 설치되어 있지 않아, 바닥 선으로 코트 위치를 추정합니다. 보정 지점을 추가하면 더 정확합니다": "Automatic court detection isn't installed; estimating the court from its lines. Adding calibration points makes it more accurate",
    "준비됨: 보정하고 분석을 시작하세요": "Ready: calibrate it and start the analysis",
    "영상을 가져오는 중입니다": "The video is being fetched",
    "차례를 기다리는 중입니다": "Waiting for its turn",
    "지금 분석하는 중입니다": "Being analyzed right now",
    "분석이 끝나 결과를 볼 수 있습니다": "Analysis finished: the results are ready to open",
    "분석이 끝나지 못했습니다. 다시 분석해 보세요": "The analysis did not finish. Try analyzing it again",
    "분석한 영상 프레임 수": "Number of video frames analyzed",
    "코트 락 평균: 코트 위치를 얼마나 확신하는지 (60% 초과면 양호)": "Average court lock: how sure the app is about where the court is (above 60% is good)",
    "이 작업의 이름을 바꿉니다": "Give this job another name",
    "이름 변경": "Rename",
    "작업 이름": "Job name",
    "작업 이름을 저장했습니다": "Job name saved",
    "이름 (선택)": "Name (optional)",
    "예: LM vs 하랑 · 1쿼터": "e.g. LM vs Harang · 1st quarter",
    "선수 이름": "Player name", "로스터": "Roster",
    "코치 보드": "Coach's board",
    "‹ 이전 단계": "‹ Previous step",
    "다음 단계 ›": "Next step ›",
    "드리블": "Dribble",
    "컷 · 이동": "Cut / run",
    "스크린 (추정)": "Screen (estimated)",
    "슛": "Shot",
    "공격": "Offence",
    "수비": "Defence",
    "영상 함께 보기": "Show video",
    "영상에 박스 표시": "Boxes on video",
    "공": "Ball",
    "이벤트를 수정했습니다": "Event changed",
    "팀 이름을 저장했습니다": "Team names saved", "유니폼 색": "Shirt colour", "이름 입력": "Type a name", "이름을 저장했습니다": "Name saved",
    "이름을 입력하고 Enter를 누르면 박스스코어에 바로 반영됩니다. 같은 영상을 재분석해도 유지됩니다.": "Type a name and press Enter: the box score changes at once. Names are kept when you re-analyze the same video.",
    "진행 중이거나 대기 중인 분석을 멈춥니다": "Stops this video's running or queued analysis",
    "이 분석을 중단할까요? 지금까지 진행된 내용은 저장되지 않습니다.": "Stop this analysis? Its progress so far is not saved.",
    "분석을 중단하는 중": "Stopping the analysis",
    "분석을 중단했습니다": "Analysis stopped",
    "분석을 중단했습니다 · 이전 결과를 유지합니다": "Analysis stopped · your earlier results are kept",
    "실행 중인 분석이 없습니다": "No analysis is running",
    "새 영상": "New video",
    "업로드": "Upload",
    "원본": "original",
    "중단됨": "interrupted",
    "서버가 다시 시작되어 분석이 중단되었습니다. 재분석을 눌러 주세요": "The server restarted and cut this analysis off. Please press Re-analyze",
    "재분석을 준비하는 중": "Preparing the re-analysis",
    "이 분석이 끝나면 재분석이 이어집니다": "The re-analysis starts when this one ends",
    "아래는 이전 분석 결과입니다": "The results below are from the previous analysis",
    // review tab
    "1 · 영상 & 박스스코어": "1 · Video & box score",
    "2 · 2D 플레이북": "2 · 2D playbook",
    "경기 영상": "Game video",
    "주석 오버레이": "Show boxes and lines",
    "코트 락 —": "Court lock —",
    "분석이 끝나면 영상이 표시됩니다": "The video appears here when the analysis is done",
    "프레임별 코트 호모그래피 신뢰도": "How well the court is lined up in each frame",
    "초록 = 코트 락 양호 · 주황/빨강 = 카메라 팬으로 신뢰도 저하": "Green = court well lined up · orange/red = less certain while the camera pans",
    "박스스코어": "Box score",
    "이름을 입력하고 Enter를 누르면 저장되고, 같은 영상을 재분석해도 유지됩니다. 스탯은 이벤트 로그에서 계산됩니다. 값을 고치려면 영상 옆 이벤트를 수정하거나 수동 이벤트를 추가하세요.": "Type a name and press Enter to save it; names are kept when you re-analyze the same video. Stats are calculated from the event log. To correct them, edit the events beside the video or add your own.",
    "트랙 → 선수 매핑": "Match tracks to players",
    "유니폼": "Jersey", "팀": "Team", "선수": "Player", "초": "Seconds", "시간 (시:분:초)": "Time (hh:mm:ss)",
    "유니폼 OCR 결과를 로스터와 연결합니다. 연결하면 스탯·플레이 이름이 즉시 바뀝니다.": "Links the jersey numbers that were read to your roster. Names in stats and plays change right away.",
    "플레이바이플레이": "Play-by-play",
    "이 영상은 분석기가 읽지 못하는 형식이라 먼저 변환하는 중입니다… (긴 경기는 20분쯤 걸립니다)": "The analyzer can't read this video format, so it is being converted first… (about 20 minutes for a long game)",
    "업로드 완료 · 먼저 영상 형식을 바꿉니다": "Upload finished · converting the video format first",
    "영상을 읽을 수 있는 형식으로 바꾸는 중": "Converting the video to a readable format",
    "영상 파일을 읽을 수 없습니다": "The video file can't be read",
    "영상을 읽을 수 있는 형식으로 바꾸지 못했습니다": "The video couldn't be converted to a readable format",
    "전체 이벤트": "All events", "전체": "All",
    "팀별로 보기": "Show one team",
    "고른 조건에 맞는 이벤트가 없습니다.": "No events match this filter.",
    "성공 슛": "Made shots", "실패 슛": "Missed shots",
    "리바운드": "Rebound", "패스": "Pass", "턴오버": "Turnover", "스틸": "Steal", "파울": "Foul", "인바운드": "In-bound", "점프볼": "Jump ball",
    "어시스트": "Assist", "블록": "Block",
    "+ 이벤트": "+ Event",
    "종류": "Type",
    "2점 성공": "2PT made", "2점 실패": "2PT missed", "3점 성공": "3PT made", "3점 실패": "3PT missed",
    "자유투 성공": "Free throw made", "자유투 실패": "Free throw missed",
    "슛 성공": "Shot made", "슛 실패": "Shot missed",
    "교체": "Substitution", "쿼터 시작": "Quarter start", "쿼터 종료": "Quarter end", "점수 조정": "Score adjustment",
    "저장": "Save", "취소": "Cancel", "수정": "Edit", "삭제": "Delete",
    "미지정": "Unassigned", "— 미지정 —": "— Unassigned —",
    "정확도 노트": "Accuracy notes",
    "이벤트가 없습니다. 자동 감지가 어려운 파울 등은 “+ 이벤트”로 추가하세요.": "No events. Add fouls and other things that can't be detected with “+ Event”.",
    "이 이벤트를 삭제할까요?": "Delete this event?",
    "슛 종류 (2pt / 3pt)": "Shot type (2pt / 3pt)",
    "이벤트 추가됨": "Event added",
    "매핑 저장": "Player saved", "스탯을 다시 계산합니다": "recalculating stats",
    // calibration
    "코트 캘리브레이션": "Court calibration",
    "— 정확도의 기준점": "— what accuracy depends on",
    "열기": "Open", "닫기": "Close",
    "코트 전체가 보이지 않아도 됩니다. ① 코트 지도에서 화면에 보이는 지점을 고르고 ② 영상에서 같은 위치를 클릭하세요. 한 직선 위에 있지 않은 4점 이상이면 코트 라인이 영상 위에 바로 그려집니다.": "The whole court doesn't have to be visible. ① Pick a point on the court map that you can see in the picture, then ② click the same spot in the picture. With 4 or more points that aren't all on one line, the court lines are drawn over the picture.",
    "양쪽 골대 화면에 하나씩": "Save one anchor for each basket",
    "앵커를 두고, 중앙 화면에는 하프라인 위 2–3점만 찍어 보정하면 가장 정확합니다.": "and, for the best result, add just 2–3 points on the half-court line in a view of the middle.",
    "프레임 시각": "Frame time",
    "프레임 가져오기": "Get frame",
    "먼저 프레임을 가져오세요": "Get a frame first",
    "마지막 점 취소": "Undo last point",
    "점 지우기": "Clear points",
    "앵커 저장": "Save anchor",
    "코트 지도": "Court map",
    "— 아래쪽이 카메라 쪽": "— the camera is at the bottom",
    "코트 기준점 선택": "Choose a court point",
    "지도에서 지점을 선택하세요": "Choose a point on the map",
    "먼저 코트 지도에서 지점을 선택하세요": "Choose a point on the court map first",
    "저장된 앵커": "Saved anchors",
    "아직 앵커가 없습니다": "No anchors yet",
    "앵커를 누르면 저장된 점과 추정한 코트가 영상 위에 보입니다": "Click an anchor to see its points and the estimated court on the video",
    "저장된 점과 추정한 코트를 봅니다": "Show the saved points and the estimated court",
    "아직 저장하지 않은 점이 지워집니다. 계속할까요?": "Points you have not saved will be removed. Continue?",
    "저장된 점과 영상으로 코트를 맞추는 중… (1분쯤)": "Fitting the court to your points and the video… (about a minute)",
    "코트를 확인하지 못했습니다": "The court could not be checked",
    "저장된 점만으로는 코트를 맞추지 못했습니다": "The saved points are not enough to place the court",
    "코트를 찾았습니다": "Court found",
    "코트가 아직 확실하지 않습니다": "The court is not certain yet",
    "이 화면은 영상과 연결되지 않았습니다": "This picture could not be connected to the video",
    "양쪽 골대 쪽을 더 찍어 주세요": "please mark more points near both hoops",
    "왼쪽 골대 쪽을 더 찍어 주세요": "please mark more points near the left hoop",
    "오른쪽 골대 쪽을 더 찍어 주세요": "please mark more points near the right hoop",
    "이 점을 확인하세요:": "check this point:",
    "주황 점: 저장한 점": "orange dots: your saved points",
    "초록 선: 추정한 코트": "green lines: the estimated court",
    "분홍 원: 추정한 골대": "pink rings: the estimated hoops",
    "영상의 다른 순간에서도 확인하세요": "Check other moments of the video too",
    "앵커 적용해 재분석": "Re-analyze with these anchors",
    "캘리브레이션 없이 분석 시작": "Start without calibration",
    "재분석은 같은 영상을 다시 처리합니다 (원본 FPS 기준).": "Re-analyzing processes the same video again (at its original FPS).",
    "코트 크기와 골대를 확인하는 중… (1분 이내)": "Checking the court's size and hoops… (under a minute)",
    "양쪽": "Both",
    "왼쪽": "Left",
    "오른쪽": "Right",
    "코트를 확인하지 못했습니다. 그래도 시작할까요?": "The court could not be checked. Start anyway?",
    "앵커를 저장한 뒤 분석을 시작하세요. 나중에 추가하면 처음부터 다시 분석해야 합니다.": "Save your anchors, then start. If you add some later, the whole analysis has to run again.",
    "맞추기 좋은 프레임을 찾는 중… (1분 이내)": "Looking for good frames to line up… (under a minute)",
    "추천 프레임을 찾지 못했습니다. 슬라이더로 직접 골라 주세요.": "No suggested frames found. Please pick one with the slider.",
    "프레임을 가져올 수 없습니다 (영상 파일 확인)": "Can't get the frame (check the video file)",
    "초록 선이 실제 코트 라인과 겹치는지 확인하세요 (5점부터 오차가 계산됩니다)": "check that the green lines sit on the real court lines (the error is calculated from 5 points)",
    "세 점이 한 직선 위에 있습니다. 다른 지점을 추가하세요": "three points are on one line; add another point",
    "보정용 앵커로 저장할 수 있습니다": "can be saved as a touch-up anchor",
    "재분석하면 적용됩니다": "used the next time you re-analyze",
    "재분석(reanalyze)하면 적용됩니다": "used the next time you re-analyze",
    "첫 앵커에는 한 직선 위에 있지 않은 점 4개 이상이 필요합니다": "The first anchor needs at least 4 points that aren't all on one line",
    "코트를 맞추지 않으면 위치·2점/3점 구분·벤치 제외가 부정확합니다. 그래도 시작할까요?": "Without lining up the court, positions, 2PT/3PT calls and keeping the bench out will be inaccurate. Start anyway?",
    "앵커를 적용해 같은 영상을 다시 분석할까요? (원본 FPS 설정 유지)": "Analyze the same video again with these anchors? (keeps the FPS setting)",
    "분석을 시작합니다": "Starting the analysis",
    "재분석을 대기열에 넣었습니다": "Re-analysis added to the queue",
    // playbook
    "플레이 선택": "Choose a play",
    "락 —": "Lock —",
    "▶ 재생": "▶ Play", "⏸ 일시정지": "⏸ Pause",
    "구간": "Position", "속도": "Speed", "이동 궤적": "Movement trails",
    "감지된 플레이": "Detected plays",
    "플레이북 라이브러리": "Playbook library",
    "플레이 이름 (예: 코너 3점 스크린)": "Play name (e.g. corner three screen)",
    "필터에 맞는 플레이가 없습니다.": "No plays match the filters.",
    "플레이가 감지되지 않았습니다. 앵커를 추가해 재분석해 보세요.": "No plays were detected. Try adding anchors and re-analyzing.",
    "플레이를 먼저 선택하세요": "Choose a play first",
    "플레이 이름을 입력하세요": "Enter a name for the play",
    "플레이북에 저장했습니다": "Saved to the playbook",
    "저장된 플레이가 없습니다": "No saved plays",
    "최근 작업": "Recent jobs",
    "아직 분석한 경기가 없습니다.": "No games analyzed yet.",
    // starting a job
    "모든 쿼터 분석이 끝났습니다. 쿼터를 열면 영상과 이벤트를 볼 수 있습니다.": "All quarters are analyzed. Open a quarter to see its video and events.",
    "불러오는 중…": "Loading…",
    "시간 형식을 확인하세요 (예: 00:01:13.6 또는 1:13.6)": "Check the time (e.g. 00:01:13.6 or 1:13.6)",
    "시작 시간 형식을 확인하세요 (예: 00:05:30 또는 000530)": "Check the start time (e.g. 00:05:30 or 000530)",
    "끝 시간 형식을 확인하세요 (예: 00:11:00 또는 001100)": "Check the end time (e.g. 00:11:00 or 001100)",
    "분석 끝 시간은 시작 시간보다 뒤여야 합니다": "The end time must be after the start time",
    "먼저 .mp4 / .mov 파일을 선택하세요": "Choose an .mp4 / .mov file first",
    "YouTube 주소를 입력하세요": "Enter a YouTube address",
    "YouTube URL 형식이 아닙니다": "That isn't a YouTube address",
    "YouTube 영상 정보를 확인하는 중…": "Checking the YouTube video…",
    "내려받기 시작": "Download started",
    "업로드 완료": "Upload complete",
    "이제 코트를 맞춰 주세요": "now line up the court",
    // server progress
    "대기열에 추가됨": "Added to the queue",
    "코트 캘리브레이션을 기다리는 중": "Waiting for the court calibration",
    "영상 파일 없음": "Video file missing",
    "실패": "Failed", "완료": "Done",
    "유튜브에서 내려받는 중": "Downloading from YouTube", "유튜브 내려받는 중": "Downloading from YouTube",
    "유튜브 다운로드 완료": "YouTube download complete", "파일 정리 중": "tidying up files",
    "다운로드 완료": "Download complete", "분석 대기": "waiting for analysis", "다운로드 실패": "Download failed",
    "영상 정보 확인 중": "Reading the video",
    "프레임별 코트 호모그래피 확정": "Lining up the court in every frame",
    "외형 매칭으로 끊긴 트랙 재결합 + 유니폼 색 클러스터링": "Working out who is who",
    "코트 좌표 변환 · 슛/패스/리바운드 판정": "Placing players on the court · finding shots, passes and rebounds",
    "ffmpeg가 필요합니다": "ffmpeg is needed",
    "코트 좌표 변환": "Placing players on the court", "슛/패스/리바운드 판정": "finding shots, passes and rebounds",
    "주석 영상 렌더링": "Drawing the video",
    "결과 저장 중": "Saving the results",
  };

  const SPOT = {
    "코트 모서리": "court corner", "3점 라인 × 베이스라인": "3PT line × baseline",
    "페인트 × 베이스라인": "paint × baseline", "자유투 라인 모서리": "free-throw line corner",
    "자유투 서클 꼭대기": "top of the free-throw circle", "3점 라인 꼭대기": "top of the 3PT line",
    "하프라인 × 사이드라인": "Half-court line × sideline", "하프라인 × 센터서클": "Half-court line × centre circle",
  };
  const count = (number, one, many = `${one}s`) => `${number} ${Number(number) === 1 ? one : many}`;
  const depth = (depthWord) => (depthWord ? ` (${depthWord === "앞쪽" ? "near" : "far"})` : "");
  const RULES = [
    [/^명단을 읽을 수 없습니다: ([\s\S]*)$/, "Can't read this line: $1"],
    [/^옷차림 확인 (\d+)%$/, "Comparing clothing $1%"],
    [/^길이 약 ([\d.]+) m$/, "about $1 m long"],
    [/^점 오차 보통 (\d+)px$/, "points usually $1px off"],
    [/^코트 확인 완료 · 길이 약 (.+) m$/, "Court confirmed: about $1 m long"],
    [/^코트가 확실하지 않습니다\. (양쪽|왼쪽|오른쪽) 골대 쪽이 보이는 프레임에서 페인트 모서리를 더 찍어 주세요\. 그래도 지금 시작할까요\?$/, (whole, side) => `The court is not certain. Please mark more corners of the paint in a frame that shows ${{ "양쪽": "each hoop", "왼쪽": "the left hoop", "오른쪽": "the right hoop" }[side]}. Start now anyway?`],
    [/^번호 판독 신뢰도 (.+)$/, "Number read with $1 certainty"],
    [/^(왼쪽|오른쪽) (.+?)(?: \((앞쪽|뒤쪽)\))?$/, (whole, side, spot, depthWord) => {
      const where = side === "왼쪽" ? "left" : "right";
      return SPOT[spot] && (SPOT[spot].startsWith("top of the ") ? SPOT[spot].replace("top of the", `Top of the ${where}`)
        : `${where[0].toUpperCase()}${where.slice(1)} ${SPOT[spot]}${depth(depthWord)}`);
    }],
    [/^(하프라인 × .+?) \((앞쪽|뒤쪽)\)$/, (whole, spot, depthWord) => SPOT[spot] && SPOT[spot] + depth(depthWord)],
    [/^(.+) → 영상에서 클릭하세요$/, (whole, spot) => `${tr(spot)} → now click it in the picture`],
    [/^(시작|업로드|분석|결과 로드|매핑|앵커 저장|저장|다운로드|API 연결) 실패: ([\s\S]*)$/, (whole, what, why) => `${{
      "시작": "Couldn't start", "업로드": "Upload failed", "분석": "Analysis failed", "결과 로드": "Couldn't load the results",
      "매핑": "Couldn't save the player", "앵커 저장": "Couldn't save the anchor", "저장": "Couldn't save",
      "다운로드": "Download failed", "API 연결": "Can't reach the server" }[what]}: ${tr(why)}`],
    [/^"([\s\S]*)" 작업을 삭제할까요\?\s[\s\S]*$/, (whole, title) => `Delete "${title}"?\nIts results and the app's copy of the video are removed for good.${whole.includes("쿼터들도") ? "\nIts analyzed quarters are deleted too." : ""}`],
    [/^삭제 실패: ([\s\S]*)$/, (whole, why) => `Couldn't delete: ${tr(why)}`],
    [/^실패: ([\s\S]*)$/, (whole, why) => `Failed: ${tr(why)}`],
    [/^플레이북을 불러오지 못했습니다: ([\s\S]*)$/, (whole, why) => `Couldn't load the playbook: ${tr(why)}`],
    [/^업로드 실패 \((\d+)\)$/, "Upload failed ($1)"],
    [/^이벤트 종류 \((.*)\)$/, "Event type ($1)"],
    [/^분석 FPS (.+)$/, (whole, value) => `Analysis FPS ${tr(value)}`],
    [/^남은 시간 ~([\d:]+)$/, "about $1 left"],
    [/^코트 락 평균 (.+)$/, "Average court lock $1"],
    [/^락 (.+)$/, "Lock $1"],
    [/^쿼터를 찾지 못했습니다: ([\s\S]*)$/, (whole, why) => `Couldn't find the quarters: ${tr(why)}`],
    [/^플레이 (\d+)$/, "Play $1"],
    [/^분석 (\d+)개 보기$/, (whole, number) => `Show ${count(number, "analysis", "analyses")}`],
    [/^앵커 (\d+)개$/, (whole, number) => count(number, "anchor")],
    [/^앵커 (\d+)개 저장됨$/, (whole, number) => `${count(number, "anchor")} saved`],
    [/^앵커 (\d+)개로 분석 시작$/, (whole, number) => `Start with ${count(number, "anchor")}`],
    [/^앵커 저장됨(?: \(오차 (.+)px\))?$/, (whole, error02) => `Anchor saved${error02 ? ` (error ${error02}px)` : ""}`],
    [/^(\d+)점$/, (whole, number) => count(number, "point")],
    [/^(\d+)점 더 필요합니다$/, (whole, number) => `${count(number, "more point", "more points")} needed`],
    [/^평균 오차 ([\d.]+)px(.*)$/, (whole, error02, rest) => `average error ${error02}px${rest ? " — check where the red points are and which map points you chose" : ""}`],
    [/^추천 프레임 (\d+)장을 차례로 맞추면 영상의 약 (\d+)%가 연결됩니다\.$/, (whole, number, percent) => `Line up ${count(number, "suggested frame")} one after another to cover about ${percent}% of the video.`],
    [/^검출 (.+)$/, "Detector $1"], [/^추적 (.+)$/, "Tracker $1"],
    [/^코트 키포인트 (ON|OFF)$/, "Court keypoints $1"], [/^포즈 크롭 (ON|OFF)$/, "Pose crops $1"],
    [/^고전 폴백 (\d+)개$/, (whole, number) => count(number, "classical fallback")],
    [/^코트 (.+)$/, "Court $1"],
    [/^([\d.]+)s 창$/, "$1s of video"], [/^분석 ([\d.]+)fps$/, "analyzing at $1fps"],
    [/^(\d+)초 구간$/, "$1 seconds"],
    [/^주석 영상 (\d+)\/(\d+) 프레임$/, "Drawing the video $1/$2 frames"],
    [/^(\d+)\/(\d+) 프레임$/, "$1/$2 frames"],
    [/^경과 ([\d:]+)$/, "$1 elapsed"], [/^약 (\d+)분 남음$/, "about $1 min left"],
    [/^트랙 (\d+)개$/, (whole, number) => count(number, "track")],
    [/^이벤트 (\d+)개$/, (whole, number) => count(number, "event")],
    [/^플레이 (\d+)개$/, (whole, number) => count(number, "play")],
    [/^등번호 판독 (\d+)\/(\d+)$/, "Reading jersey numbers $1/$2"],
    [/^VLM이 애매한 슛 (\d+)건의 성공\/실패를 뒤집었습니다$/, (whole, number) => `VLM changed made/missed on ${count(number, "unclear shot")}`],
    [/^VLM이 트랙 (\d+)개의 등번호를 새로 읽거나 고쳤습니다$/, (whole, number02) => `VLM read or corrected the number on ${count(number02, "track")}`],
    [/^샤프도 필터: (\d+)프레임이 흐림으로 판정되어 판단용 샘플링에서 제외\/대체됨$/, (whole, number) => `Sharpness filter: ${count(number, "blurred frame")} skipped or replaced`],
    [/^호모그래피 평균 신뢰도 (\d+%)$/, "Average court lock $1"],
  ];

  const HANGUL = /[가-힣]/;
  function piece(text) {
    if (!HANGUL.test(text)) return text;
    if (Object.hasOwn(WORDS, text)) return WORDS[text];
    for (const [pattern, to] of RULES) {
      const found = text.match(pattern);
      const out = found && (typeof to === "string" ? text.replace(pattern, to) : to(...found));
      if (out) return out;
    }
    return null;
  }
  function tr(raw) {
    const text = String(raw);
    if (!HANGUL.test(text)) return text;
    const core = text.trim().replace(/\s+/g, " ");
    const whole = piece(core);
    const out = whole ?? core.split(" · ").map((part) => piece(part) ?? part).join(" · ");
    return text.match(/^\s*/)[0] + out + text.match(/\s*$/)[0];
  }

  let lang = "ko";
  try { lang = localStorage.getItem("cv-lang") === "en" ? "en" : "ko"; } catch (_) { /* storage blocked */ }

  const ATTRS = ["title", "placeholder", "aria-label", "alt"];
  const KEEP = "#jobTitle, #runName, #runPart, .j-title > span, .j-sub, #fileLabel, #langBtn, script, style";   // people's own words stay as typed
  const texts = new WeakMap();                    // node -> { ko, en }
  const attrs = new WeakMap();                    // element -> { attribute: { ko, en } }

  function show(saved, now, write) {
    // new text from the page replaces what was remembered; our own does not
    if (!saved || (now !== saved.en && now !== saved.ko)) {
      if (!HANGUL.test(now)) return null;
      saved = { ko: now, en: tr(now) };
    }
    const want = lang === "en" ? saved.en : saved.ko;
    if (now !== want) write(want);
    return saved;
  }
  function text(node) {
    if (node.parentElement?.closest(KEEP)) return;
    const saved = show(texts.get(node), node.data, (value) => { node.data = value; });
    if (saved) texts.set(node, saved); else texts.delete(node);
  }
  function attributes(el) {
    if (el.id === "langBtn") return;
    for (const name of ATTRS) {
      const now = el.getAttribute(name);
      if (now === null) continue;
      const mine = attrs.get(el) || {};
      mine[name] = show(mine[name], now, (value) => el.setAttribute(name, value));
      attrs.set(el, mine);
    }
  }
  function walk(root) {
    if (root.nodeType === Node.TEXT_NODE) return text(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    attributes(root);
    const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (it.nextNode()) (it.currentNode.nodeType === Node.TEXT_NODE ? text : attributes)(it.currentNode);
  }

  function button() {
    const btn = document.getElementById("langBtn");
    if (!btn) return;
    btn.textContent = lang === "en" ? "한국어" : "English";
    btn.lang = lang === "en" ? "ko" : "en";
    btn.title = lang === "en" ? "한국어로 보기" : "Show in English";
  }
  function setLang(next) {
    lang = next;
    try { localStorage.setItem("cv-lang", lang); } catch (_) { /* this visit only */ }
    document.documentElement.lang = lang;
    button();
    walk(document.body);
  }

  document.documentElement.lang = lang;
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") text(record.target);
      else if (record.type === "attributes") attributes(record.target);
      else record.addedNodes.forEach(walk);
    }
  }).observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });

  for (const name of ["confirm", "prompt", "alert"]) {
    const original = window[name].bind(window);
    window[name] = (message, ...rest) => original(lang === "en" ? tr(message ?? "") : message, ...rest);
  }
  document.addEventListener("DOMContentLoaded", () => {
    button();
    document.getElementById("langBtn").addEventListener("click", () => setLang(lang === "en" ? "ko" : "en"));
  });
})();
