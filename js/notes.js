/* The accuracy notes of a quarter: what the user can still do, plain facts, and names of engines and files.
 * The analysis writes its notes as English sentences (backend/pipeline); each is turned into a row here.
 * A note this file does not know stays visible as it is. */
(() => {
  const share = (value) => `${Math.round((value || 0) * 100)}%`;
  const ACT = [      // [the note, the text, where its button leads]
    [/frames show a part of the gym no anchor connects to/, "일부 화면은 코트 설정과 연결되지 않아 위치를 알 수 없습니다.", "court"],
    [/^anchor at .* disagrees with|too few points to stand alone/, "코트에 찍은 점 중 맞지 않거나 부족한 곳이 있습니다.", "court"],
    [/^homography fallback|^no user anchors|^no anchors and|without a court map|^2PT\/3PT calls are estimates/, "코트를 설정하지 않아 선수 위치와 2점/3점 구분은 추정값입니다.", "court"],
    [/^court lines do not fit|^too much of the video does not fit|colour is not clear enough|^low mean homography/, "코트 선이 영상과 잘 맞지 않는 곳이 있습니다. 확인해 주세요.", "court"],
    [/GPUs ran out of memory|^tracker failed in/, "그래픽 카드 메모리가 부족해 일부를 읽지 못했습니다. 다른 프로그램을 닫고 재분석해 주세요.", "again"],
  ];
  const FACT = [     // [the note, its name, what it says]
    [/^shots judged from the ball's 3D path and the scoreboard/, "슛 판정 기준", () => "공 궤적, 점수판"],
    [/^shots judged from the ball's 3D path$/, "슛 판정 기준", () => "공 궤적"],
    [/^(\d+) referee track/, "기록에서 제외", ([, count]) => `심판으로 본 구간 ${count}개`],
    [/^(\d+) changes of camera: .*\((\d+)% of the video\), (\d+) replay/, "주 카메라 화면", ([, , part, replays]) => (Number(replays) ? `영상의 ${part}% (리플레이 ${replays}개 제외)` : `영상의 ${part}%`)],
    [/^샤프도 필터: (\d+)프레임/, "제외한 흐린 프레임", ([, count]) => (Number(count) ? `${count}개` : "")],
    [/this court is about ([\d.]+) m long/, "코트 길이", ([, metres]) => (Math.abs(metres - 28) >= 0.5 ? `약 ${metres} m (기본 28 m)` : "")],
    [/^(\d+) free throw\(s\) named/, "클로즈업에서 확인한 자유투", ([, count]) => `${count}개`],
    [/^sound: (\d+) horn/, "버저 소리", ([, count]) => `${count}번 들림`],
    [/^sound not read/, "버저 소리", () => "읽지 못함"],
    [/^3D ball analysis failed/, "슛 판정 기준", () => "단순 규칙 (공의 궤적을 구하지 못함)"],
  ];
  // counted afresh from the plays, so they go away once they are done
  const COUNTED = /basket\(s\) on the scoreboard have no player|^fouls come from the scoreboard|play\(s\) worth a look|^코트 인식률 평균/;
  const INNER = /^(detector:|ball finder:|court keypoints|learned court keypoints|pose-guided|local VLM|calibration anchors supplied|court lines matched|one turning camera|both hoops found|re-ID stitched|line alignment|jersey VLM not loaded)/;

  window.accuracyNotes = (result, nobody) => {
    const act = [], facts = [], inner = [], other = [];
    const add = (text, to) => { if (!act.some((each) => each.text === text)) act.push({ text, to }); };
    if (nobody.baskets) add(`득점 ${nobody.baskets}개에 선수가 없습니다.`, "nobody");
    if (nobody.fouls) add(`파울 ${nobody.fouls}개에 선수가 없습니다. 점수판에는 파울한 선수가 나오지 않습니다.`, "nobody");
    const court = result.homography?.mean_confidence;
    if (court != null) {
      if (court < 0.6) add("코트 인식률이 60%보다 낮습니다.", "court");
      facts.push(["코트 인식률", `${share(court)} · ${court > 0.6 ? "양호" : court > 0.3 ? "주의" : "낮음"}`]);
    }
    const engines = result.engines || {}, second = engines.vlm || {};
    const ran = [second.parseq, second.qwen].some((each) => each?.available);
    if (engines.vlm) facts.push(["등번호, 불확실한 슛", ran ? "재확인 완료" : "한 번 확인"]);
    for (const note of result.warnings || []) {
      if (COUNTED.test(note)) continue;
      const todo = ACT.find(([rule]) => rule.test(note)), fact = FACT.find(([rule]) => rule.test(note));
      if (todo) add(todo[1], todo[2]);
      if (fact) {
        const said = fact[2](note.match(fact[0]));
        if (said && !facts.some(([name]) => name === fact[1])) facts.push([fact[1], said]);
      }
      if (todo || fact || INNER.test(note)) inner.push(note); else other.push(note);
    }
    const using = [engines.detector, engines.tracker, engines.homography, engines.jersey_ocr].filter(Boolean).map((name) => String(name).split("/").pop());
    if (using.length) inner.unshift(using.join(" · "));
    return { act, facts, inner, other };
  };
})();
