// The app's own page: says what the services do now and starts them when asked.

const SAYS = {
  starting: ["Otium is starting", "This takes a few seconds, and longer after an update.", null],
  updating: ["Otium is updating", "This takes a minute, and a few when the app itself changed. Your data was copied first.", null],
  running: ["Almost there", "Opening the dashboard.", null],
  stopping: ["Otium is stopping", "What it did is saved.", null],
  stopped: ["Otium is resting", "It finds no jobs and sends nothing until you start it. Everything is saved.", "Start Otium"],
  failed: ["Otium could not go on", null, "Try again"],
};
const small = new URLSearchParams(location.search).has("small");
const [title, text, button] = ["h1", "p", "button"].map((name) => document.querySelector(name));

document.body.classList.toggle("small", small);
button.addEventListener("click", () => window.otiumApp.start());

function draw({ phase, problem }) {
  const [head, line, action] = SAYS[phase];
  document.body.classList.toggle("starting", ["starting", "updating", "running"].includes(phase));
  title.textContent = head;
  text.textContent = problem ?? line ?? "";
  button.hidden = action === null;
  button.textContent = action ?? "";
  if (small) window.otiumApp.fit(document.querySelector("header").offsetHeight + document.querySelector("main").scrollHeight);
}
window.otiumApp.onState(draw);
window.otiumApp.state().then(draw);
