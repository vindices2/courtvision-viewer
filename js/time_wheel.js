/* Times of plays on a phone: columns to scroll instead of the keyboard.
 *
 * Works on the fields marked data-time-wheel and only with a finger; with a mouse they stay
 * plain fields. A field that is closed without a change keeps its text, so a play that was not
 * moved keeps its exact frame (app.js compares the text).
 */
const touch = window.matchMedia("(pointer: coarse)");
const ROW = 40;                                   // px, the height of a row in styles.css
const COLUMNS = [["시", 24], ["분", 60], ["초", 60], ["1/10초", 10]];

const sheet = document.createElement("dialog");
sheet.className = "time-sheet";
sheet.setAttribute("aria-label", "시간 선택");
sheet.innerHTML = `<div class="wheels">${COLUMNS.map(([name, count]) => `<div class="wheel-col"><span>${name}</span>
  <div class="wheel" tabindex="0" role="listbox" aria-label="${name}">${Array.from({ length: count }, (_, number) =>
    `<button type="button" role="option" tabindex="-1">${count > 10 ? String(number).padStart(2, "0") : number}</button>`).join("")}</div></div>`).join("")}</div>
  <div class="row tight"><button type="button" class="btn ghost" data-cancel>취소</button><button type="button" class="btn" data-done>확인</button></div>`;
document.body.append(sheet);
const wheels = [...sheet.querySelectorAll(".wheel")];
let field = null, before = "";

const chosen = (wheel) => Math.max(0, Math.min(wheel.children.length - 1, Math.round(wheel.scrollTop / ROW)));
const mark = (wheel) => [...wheel.children].forEach((row, number) => row.setAttribute("aria-selected", number === chosen(wheel)));
const typed = () => {
  const [hours, minutes, seconds, tenths] = wheels.map(chosen), two = (number) => String(number).padStart(2, "0");
  return `${two(hours)}:${two(minutes)}:${two(seconds)}.${tenths}`;
};

function open(input) {
  const parts = input.value.trim().match(/^(?:(\d+):)?(\d+):(\d+)(?:\.(\d))?/) || [];
  const start = parts.slice(1).map((part) => Number(part) || 0);
  field = input;
  sheet.showModal();
  // hours only where the times have them (the whole game on the shared page)
  wheels[0].parentElement.classList.toggle("hidden", !start[0]);
  wheels.forEach((wheel, at) => { wheel.scrollTop = (start[at] || 0) * ROW; mark(wheel); });
  before = typed();
}

for (const wheel of wheels) {
  wheel.addEventListener("scroll", () => mark(wheel), { passive: true });
  wheel.addEventListener("click", (event) => {
    const row = event.target.closest("button");
    if (row) wheel.scrollTo({ top: [...wheel.children].indexOf(row) * ROW, behavior: "smooth" });
  });
  wheel.addEventListener("keydown", (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) { event.preventDefault(); wheel.scrollTop = (chosen(wheel) + step) * ROW; }
  });
}
sheet.querySelector("[data-cancel]").addEventListener("click", () => sheet.close());
sheet.querySelector("[data-done]").addEventListener("click", () => {
  if (typed() !== before) {
    field.value = typed();
    for (const name of ["input", "change"]) field.dispatchEvent(new Event(name, { bubbles: true }));
  }
  sheet.close();
});
sheet.addEventListener("click", (event) => { if (event.target === sheet) sheet.close(); });

const fields = [...document.querySelectorAll("[data-time-wheel]")];
const suit = () => fields.forEach((input) => { input.readOnly = touch.matches; });     // no keyboard comes up
for (const input of fields) input.addEventListener("click", () => { if (touch.matches) open(input); });
touch.addEventListener("change", suit);
suit();
