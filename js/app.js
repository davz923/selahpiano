(function () {
  "use strict";

  /* ---------- piano ---------- */
  var SOLFA = ["도", "도#", "레", "레#", "미", "파", "파#", "솔", "솔#", "라", "라#", "시"];
  var LETTER = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  var COLOR = ["#FF6B6B", "#FF8E8E", "#FF9F43", "#FFB86B", "#F2B705", "#4CC38A", "#6FD3A8", "#4FA8FF", "#79BDFF", "#7C83FD", "#A0A5FF", "#B987F5"];
  // physical key codes (layout-independent, works with Korean IME): C4..B4 then C5..C6
  var CODES = ["KeyZ", "KeyS", "KeyX", "KeyD", "KeyC", "KeyV", "KeyG", "KeyB", "KeyH", "KeyN", "KeyJ", "KeyM",
               "KeyQ", "Digit2", "KeyW", "Digit3", "KeyE", "KeyR", "Digit5", "KeyT", "Digit6", "KeyY", "Digit7", "KeyU", "KeyI"];
  var FIRST = 60, LAST = 84; // C4 .. C6, 25 keys, 15 white

  function freq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); } // A4 = 440 Hz
  window.selahFreq = freq;

  var piano = document.getElementById("piano");
  var bubble = document.getElementById("bubble");
  var keys = {};
  var whiteIndex = 0;
  for (var m = FIRST; m <= LAST; m++) {
    var pc = m % 12, black = LETTER[pc].length > 1;
    var el = document.createElement("div");
    el.className = "key " + (black ? "black" : "white");
    el.dataset.midi = m;
    el.style.setProperty("--c", COLOR[pc]);
    var code = CODES[m - FIRST];
    var kb = code.replace("Key", "").replace("Digit", "");
    el.setAttribute("aria-label", SOLFA[pc] + " " + LETTER[pc] + Math.floor(m / 12 - 1));
    el.innerHTML = (black ? "" : '<span class="nm">' + SOLFA[pc] + "</span>") + '<span class="kb">' + kb + "</span>";
    if (black) el.style.setProperty("--i", whiteIndex); else whiteIndex++;
    piano.appendChild(el);
    keys[m] = el;
  }

  var ctx = null, master = null;
  function audio() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      var comp = ctx.createDynamicsCompressor();
      master.connect(comp); comp.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  var voices = {};
  window.selahLastFreqs = [];
  function noteOn(midi) {
    var el = keys[midi];
    if (!el || voices[midi]) return;
    el.classList.add("on");
    show(midi);
    var ac = audio();
    if (!ac) return;
    var f = freq(midi), t = ac.currentTime;
    var g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.6, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    var lp = ac.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = Math.min(9000, f * 8);
    var o1 = ac.createOscillator(); o1.type = "triangle"; o1.frequency.value = f;
    var o2 = ac.createOscillator(); o2.type = "sine"; o2.frequency.value = f * 2;
    var g2 = ac.createGain(); g2.gain.value = 0.25;
    o1.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(master);
    o1.start(t); o2.start(t); o1.stop(t + 2.7); o2.stop(t + 2.7);
    voices[midi] = { g: g, o: [o1, o2] };
    window.selahLastFreqs.push(Math.round(o1.frequency.value * 100) / 100);
  }
  function noteOff(midi) {
    var el = keys[midi];
    if (el) el.classList.remove("on");
    var v = voices[midi];
    if (!v) return;
    delete voices[midi];
    var t = ctx.currentTime;
    v.g.gain.cancelScheduledValues(t);
    v.g.gain.setValueAtTime(Math.max(v.g.gain.value, 0.0001), t);
    v.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    v.o.forEach(function (o) { try { o.stop(t + 0.4); } catch (e) {} });
  }
  function show(midi) {
    var pc = midi % 12;
    bubble.innerHTML = '<span class="solfa" style="background:' + COLOR[pc] + '">' + SOLFA[pc] + "</span>" +
      '<span class="meta">' + LETTER[pc] + Math.floor(midi / 12 - 1) + " · " + freq(midi).toFixed(1) + " Hz</span>";
  }

  // one note can be held by several sources at once (keyboard key + mouse + fingers):
  // it sounds while at least one holds it and stops only when the last lets go
  var holders = {}; // midi -> count
  function press(midi) {
    holders[midi] = (holders[midi] || 0) + 1;
    if (holders[midi] === 1) noteOn(midi);
  }
  function release(midi) {
    if (!holders[midi]) return;
    holders[midi]--;
    if (holders[midi] === 0) { delete holders[midi]; noteOff(midi); }
  }

  // pointer: mouse, pen, touch (with glide across keys)
  var active = {}; // pointerId -> midi
  function keyAt(x, y) {
    var el = document.elementFromPoint(x, y);
    while (el && el !== piano && !(el.dataset && el.dataset.midi)) el = el.parentNode;
    return el && el !== piano && el.dataset ? +el.dataset.midi : null;
  }
  function move(id, midi) {
    if (active[id] === midi) return;
    if (active[id] != null) release(active[id]);
    active[id] = midi;
    if (midi != null) press(midi);
  }
  piano.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    if (piano.setPointerCapture) { try { piano.setPointerCapture(e.pointerId); } catch (x) {} }
    move(e.pointerId, keyAt(e.clientX, e.clientY));
  });
  piano.addEventListener("pointermove", function (e) {
    if (!(e.pointerId in active)) return;
    move(e.pointerId, keyAt(e.clientX, e.clientY));
  });
  function end(e) {
    if (!(e.pointerId in active)) return;
    if (active[e.pointerId] != null) release(active[e.pointerId]);
    delete active[e.pointerId];
  }
  piano.addEventListener("pointerup", end);
  piano.addEventListener("pointercancel", end);
  piano.addEventListener("contextmenu", function (e) { e.preventDefault(); });

  // computer keyboard
  var held = {};
  document.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || dlg.open) return;
    var i = CODES.indexOf(e.code);
    if (i < 0) return;
    e.preventDefault();
    if (held[e.code]) return;
    held[e.code] = true;
    press(FIRST + i);
  });
  document.addEventListener("keyup", function (e) {
    var i = CODES.indexOf(e.code);
    if (i < 0 || !held[e.code]) return;
    held[e.code] = false;
    release(FIRST + i);
  });
  window.addEventListener("blur", function () {
    Object.keys(voices).concat(Object.keys(holders)).forEach(function (m) { noteOff(+m); });
    held = {}; active = {}; holders = {};
  });

  /* ---------- classes (facts: _round/evidence/piano/FACTS.md) ---------- */
  var CLASSES = [
    { t: "토요 유아 클래스", s: "4~6세 · 첫 피아노", c: "#FF7FA3",
      d: "처음 만나는 건반, 하나씩 알아가는 음표. 아이 눈높이에 맞춰 기초부터 차근차근, 놀이처럼 배워요.",
      f: [["요일", "매주 토요일"], ["시간", "오전 10시 ~ 오후 1시 30분 중 40분"], ["대상", "4~6세 (7세는 별도 문의)"]],
      p: ["피아노 기초부터 차근차근", "음악과 친해지는 즐거운 경험", "2027년 신입 원생 모집 중"] },
    { t: "뮤지토리", s: "4~5세 · 놀이로 배우는 음악", c: "#FFC94D",
      d: "교구, 그림책, 게임, 미술 활동으로 음악과 친해지는 놀이식 음악 수업이에요.",
      f: [["요일", "토요일"], ["형태", "그룹 수업"], ["체험", "체험 수업 가능"]],
      p: ["동화 이야기와 음악 이론을 함께", "한글을 몰라도 시작할 수 있어요"] },
    { t: "부모님과 함께", s: "아이와 부모님이 같이", c: "#5CCFA4",
      d: "부모님과 함께 하고 싶은 친구들을 위해 2026년 1월에 따로 연 토요일 수업이에요.",
      f: [["요일", "토요일"], ["2026년 1월", "12:30 ~ 13:20"], ["2027년", "운영 여부는 전화 문의"]],
      p: ["아이 곁에서 같이 듣는 수업"] },
    { t: "초등 · 중등 클래스", s: "초등부 평일 · 중등 문의", c: "#6FB7FF",
      d: "평일에는 초등부 친구들이 수업해요. 중등 클래스도 있어요.",
      f: [["초등부", "평일 · 시간은 전화로 안내"], ["중등부", "요일 · 시간 문의"]],
      p: [] },
    { t: "성인 · 시니어 피아노", s: "처음도, 다시도 환영", c: "#B987F5",
      d: "취향에 맞춰 곡을 정하고 레슨해요. 계이름을 몰라도 괜찮아요.",
      f: [["횟수", "주 1회 / 2회 선택"], ["시간", "오전 · 저녁"], ["반", "평일 오전반 · 토요일 성인반"], ["수업료", "상담 안내"]],
      p: ["기초반 (바이엘, 체르니)", "클래식 완성반", "재즈 · OST", "CCM · 반주법"] },
    { t: "우쿨렐레", s: "아이부터 시니어까지", c: "#FF9F43",
      d: "음악을 처음 배워도, 계이름을 몰라도 쉽게 따라 할 수 있는 악기예요.",
      f: [["형태", "개인 레슨 또는 그룹 레슨"]],
      p: ["기초부터 꼼꼼하게"] }
  ];

  var list = document.getElementById("items");
  CLASSES.forEach(function (c, i) {
    var li = document.createElement("li");
    li.innerHTML = '<button class="item" type="button" style="--c:' + c.c + '"><span class="no">' + (i + 1) +
      "</span><span><b>" + c.t + "</b><span>" + c.s + '</span></span><span class="chev" aria-hidden="true">›</span></button>';
    li.firstChild.addEventListener("click", function () { open(i); });
    list.appendChild(li);
  });

  var dlg = document.getElementById("dlg"), cur = 0, opener = null;
  function fill(i) {
    var c = CLASSES[i];
    cur = i;
    dlg.style.setProperty("--c", c.c);
    document.getElementById("dlg-no").textContent = (i + 1) + " / " + CLASSES.length;
    document.getElementById("dlg-title").textContent = c.t;
    document.getElementById("dlg-desc").textContent = c.d;
    document.getElementById("dlg-facts").innerHTML = c.f.map(function (r) {
      return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "</dd></div>";
    }).join("");
    document.getElementById("dlg-points").innerHTML = c.p.map(function (x) { return "<li>" + x + "</li>"; }).join("");
  }
  function open(i) {
    opener = document.activeElement;
    fill(i);
    dlg.showModal();
    document.body.classList.add("lock");
  }
  dlg.addEventListener("close", function () {
    document.body.classList.remove("lock");
    if (opener && opener.focus) opener.focus();
  });
  dlg.addEventListener("click", function (e) {
    if (e.target === dlg || e.target.hasAttribute("data-close")) dlg.close();
  });
  document.getElementById("prev").addEventListener("click", function () { fill((cur + CLASSES.length - 1) % CLASSES.length); });
  document.getElementById("next").addEventListener("click", function () { fill((cur + 1) % CLASSES.length); });
  dlg.addEventListener("keydown", function (e) {
    if (e.key === "ArrowLeft") document.getElementById("prev").click();
    if (e.key === "ArrowRight") document.getElementById("next").click();
  });

  /* ---------- news (RSS titles, FACTS.md section 5) ---------- */
  var NEWS = [
    ["2026.12", "2027 토요클래스 신입 원생 모집"],
    ["2026.11", "셀라 크리스마스 시네마 파티"],
    ["2026.10", "제12회 셀라 정기연주회"],
    ["2026.08", "한국 영재음악청소년 콩쿨 대상 수상"],
    ["2026.05", "해외에서 온 친구들 여름방학 단기특강"],
    ["2026.04", "미리 어린이날, 셀라에서 놀자"]
  ];
  document.getElementById("news").innerHTML = NEWS.map(function (n) {
    return "<li><time>" + n[0] + "</time><b>" + n[1] + "</b></li>";
  }).join("");

  /* ---------- hash views ---------- */
  var VIEWS = ["home", "week", "news", "visit"];
  function route() {
    var v = location.hash.replace("#", "");
    if (VIEWS.indexOf(v) < 0) v = "home";
    VIEWS.forEach(function (name) {
      document.getElementById("view-" + name).hidden = name !== v;
    });
    document.querySelectorAll(".tabs a").forEach(function (a) {
      if (a.dataset.view === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);
  route();
})();
