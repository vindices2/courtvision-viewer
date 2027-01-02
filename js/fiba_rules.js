/* The FIBA rules this app follows, for whoever wants to look one up: what counts, and what the
 * app does with it. Based on FIBA's Statisticians' Manual, in our own words. Both languages are
 * here side by side, so a rule can't be changed in one of them only. */
(() => {
  const RULES = [
    ["슛 시도", "Shot attempt",
      "골대를 향해 던진 공은 시도입니다. 던지다 파울을 당해 들어가지 않은 슛은 시도가 아닙니다.",
      "Any ball thrown at the basket is an attempt. A missed shot is not an attempt if the shooter was fouled.",
      "점수판에 점수가 올라가면 성공, 아니면 실패로 봅니다. 슛인지 패스인지 모르면 묻습니다.",
      "If the scoreboard adds points, the shot was made. If not, it was missed. If it could have been a pass, the app asks you."],
    ["쿼터 종료", "End of the quarter",
      "버저가 울리기 전에 공이 손을 떠났으면 인정됩니다. 그 뒤의 플레이는 세지 않습니다.",
      "A shot counts if the ball left the shooter's hands before the horn. Nothing after that counts.",
      "점수판 시계와 버저 소리를 함께 봅니다. 아슬아슬하면 묻습니다. 영상에 소리가 없으면 시계만 봅니다.",
      "The app uses the scoreboard clock and the sound of the horn together, and asks you about close calls. If the video has no sound, it uses only the clock."],
    ["자유투", "Free throws",
      "파울당한 선수가 모두 던집니다. 마지막 자유투가 아니면 놓쳐도 리바운드가 없습니다.",
      "The fouled player takes all of them. Only a miss on the last one can lead to a rebound.",
      "시계가 멈춘 동안의 슛을 자유투로 봅니다.",
      "Shots taken while the clock is stopped are recorded as free throws."],
    ["리바운드", "Rebound",
      "놓친 슛 뒤에 공을 확실히 잡은 선수의 기록입니다. 잡자마자 빼앗겨도 리바운드입니다. 손만 닿은 것은 아니지만, 팀 동료에게 일부러 쳐 준 공은 쳐 준 선수의 리바운드입니다.",
      "Credited to the player who gains control of the ball after a missed shot, even if it is taken away at once. Just touching the ball is not a rebound, but a deliberate, controlled tap to a teammate counts as one for the player who tapped it.",
      "슛이 빗나간 뒤 공을 처음 제대로 잡은 선수에게 줍니다. 일부러 쳐 준 공인지는 구별하지 못하니 직접 바꿔 주세요.",
      "Credited to the first player who clearly controls the ball after the miss. The app cannot recognize a deliberate tap, so please change the player yourself."],
    ["팀 리바운드", "Team rebound",
      "놓친 공을 아무도 잡기 전에 밖으로 나가거나 파울이 불리면, 공을 얻은 팀의 리바운드입니다.",
      "If a missed shot goes out of bounds, or a foul is called before anyone controls the ball, the rebound is credited to the team that gets the ball.",
      "선수 없이 팀 줄에 기록합니다. 어느 팀 공인지 모르면 넣지 않습니다.",
      "Listed in the team row, without a player. If it is unclear which team got the ball, no rebound is added."],
    ["어시스트", "Assist",
      "바로 득점으로 이어진 패스입니다. 드리블 횟수는 상관없지만, 득점한 선수가 수비를 돌아 제쳐야 했다면 어시스트가 아닙니다.",
      "A pass that leads straight to a basket. The number of dribbles does not matter, but it is not an assist if the scorer had to get around a defender.",
      "공을 오래 끌었거나 골대까지 많이 돌아갔으면 어시스트를 주지 않습니다.",
      "No assist is given if the scorer held the ball for a long time or took a much longer route to the basket."],
    ["턴오버", "Turnover",
      "슛 없이 상대에게 공을 넘긴 것입니다. 나쁜 패스는 던진 선수, 좋은 패스를 놓친 것은 받는 선수의 턴오버입니다.",
      "Losing the ball without taking a shot. A bad pass is the passer's turnover. A good pass that is dropped is the receiver's.",
      "마지막으로 공을 가진 선수에게 줍니다. 놓친 패스는 구별하지 못하니, 받는 선수의 실수였다면 직접 바꿔 주세요.",
      "Charged to the last player who had the ball. The app cannot recognize a dropped pass, so please change the player yourself if it was the receiver's mistake."],
    ["팀 턴오버", "Team turnover",
      "샷클락 위반, 8초 위반, 드로인 5초 위반은 마지막으로 공을 가진 선수가 아니라 팀의 턴오버이며, 상대의 스틸도 없습니다. 가까이에서 수비받는 선수의 5초 위반, 3초 위반, 트래블링, 백코트 위반은 그 선수의 턴오버입니다. 림에 맞지 않은 슛 뒤에 아무도 공을 잡기 전에 샷클락이 끝나면 슛 실패와 팀 턴오버이고 리바운드는 없습니다.",
      "Shot clock, 8-second and 5-second throw-in violations are charged to the team, not to the last player with the ball, and nobody gets a steal. 5 seconds while closely guarded, 3 seconds, travelling and backcourt violations are the player's turnover. If a shot misses the ring and the shot clock runs out before anyone controls the ball, it is a missed shot and a team turnover, with no rebound.",
      "점수판의 샷클락이 0이 된 뒤 상대 팀이 드로인하면 팀 턴오버로 기록하고, 그 무렵 슛이 있었으면 묻습니다. 8초 위반 같은 장면은 항상 묻습니다. 샷클락이 보이지 않는 경기와 드로인 5초 위반은 알아보지 못하니, 종류를 '팀 턴오버'로 바꿔 주세요.",
      "Recorded as a team turnover when the shot clock on the scoreboard reaches 0 and the other team then throws in. If there was a shot around that time, the app asks you. It always asks about a possible 8-second violation. It cannot recognize these if the shot clock is not visible, nor a 5-second throw-in violation, so please change the type to Team turnover."],
    ["스틸", "Steal",
      "수비가 직접 공을 빼앗거나 가로챈 것입니다. 슛하려는 공을 어깨보다 아래에서 쳐내 수비 팀이 잡은 것도 턴오버와 스틸입니다. 심판이 경기를 멈춘 뒤 받은 공이나 상대가 스스로 놓친 공은 스틸이 아닙니다.",
      "A defender takes the ball away or intercepts it. Knocking it loose below shoulder height before a shot is also a turnover and a steal if the defense gets it. There is no steal if the ball was dead, or if the other team simply dropped it.",
      "2초 안에 경기가 이어지고 상대가 공을 잡았을 때만 넣습니다.",
      "Added only if play continues and the other team has the ball within 2 seconds."],
    ["블록슛", "Block",
      "수비가 슛을 확실히 막거나 방향을 바꿔 들어가지 않게 한 것입니다. 어깨보다 위라면 공이 손을 떠나기 전이어도 블록슛입니다. 슛 실패와 리바운드도 함께 기록하고, 공이 밖으로 나가면 팀 리바운드입니다. 공이 림에 맞은 뒤이거나, 슛이 들어갔거나, 던진 선수가 파울을 당했으면 블록슛이 아닙니다.",
      "A defender clearly stops or deflects a shot and it misses. Above shoulder height it counts even before the ball leaves the hands. A missed shot and a rebound are recorded too; if the ball goes out, it is a team rebound. There is no block after the ball has hit the rim, on a made shot, or if the shooter was fouled.",
      "블록일 수 있는 장면은 묻습니다. 공이 손에서 떠나기 전에 막힌 슛은 놓칠 수 있으니 직접 추가해 주세요.",
      "The app asks you when a shot may have been blocked. It can miss a shot that is stopped before it leaves the shooter's hands, so please add those yourself."],
    ["헬드볼", "Held ball",
      "두 선수가 공을 함께 잡으면 화살표가 공을 정합니다. 수비 팀이 얻을 때만 턴오버와 스틸입니다.",
      "When two players hold the ball, the possession arrow decides who gets it. It is a turnover and a steal only if the defense gets the ball.",
      "아직 알아보지 못합니다. 직접 추가해 주세요.",
      "The app cannot recognize this yet. Please add it yourself."],
    ["파울", "Foul",
      "파울 뒤에는 자유투나 상대 팀의 드로인가 이어집니다.",
      "A foul is followed by free throws or by the other team's throw-in.",
      "점수판의 팀 파울이 늘면 기록합니다. 누구의 파울인지는 점수판에 없으니 직접 선택해 주세요.",
      "Recorded when the scoreboard counts one more team foul. The scoreboard does not show who committed it, so please choose the player."],
  ];
  const HEAD = { ko: ["규칙", "앱에서는"], en: ["Rule", "In the app"] };

  function fill(box) {
    const english = document.documentElement.lang === "en";
    const [rule, app] = HEAD[english ? "en" : "ko"];
    box.replaceChildren(...RULES.map((row) => {
      const [name, says, does] = [0, 2, 4].map((at) => row[at + (english ? 1 : 0)]);
      const part = document.createElement("section");
      const line = (tag, text, label) => {
        const node = document.createElement(tag);
        if (label) node.append(Object.assign(document.createElement("b"), { textContent: `${label} ` }));
        node.append(text);
        part.append(node);
      };
      line("h3", name);
      line("p", says, rule);
      line("p", does, app);
      return part;
    }));
  }

  document.addEventListener("DOMContentLoaded", () => {
    const sheet = document.getElementById("rulesSheet"), button = document.getElementById("rulesBtn");
    if (!sheet || !button) return;
    button.addEventListener("click", () => { fill(sheet.querySelector("[data-rules]")); sheet.showModal(); });
    sheet.addEventListener("click", (event) => { if (event.target === sheet || event.target.closest("[data-close]")) sheet.close(); });
  });
})();
