import { getEntries } from "./lib/storage.js";
import { mountDiscoverPage } from "./pages/discover.js";
import { mountLibraryPage } from "./pages/library.js";
import { openDetails } from "./pages/details.js";

const app = document.querySelector("#app-main");
const dialog = document.querySelector("#detail-dialog");
const detailContent = document.querySelector("#detail-content");
const searchInput = document.querySelector("#search-input");
let currentPage;

async function updateSavedCount() {
  const entries = await getEntries();
  document.querySelector("#saved-count").textContent = entries.length;
}

async function showDetails(key) {
  await openDetails(dialog, detailContent, key, async () => {
    await updateSavedCount();
    if (location.hash === "#library") await currentPage?.render();
    else await currentPage?.refreshStats();
  });
}

async function navigate() {
  const page = location.hash === "#library" ? "library" : "discover";
  document.querySelectorAll(".nav-link").forEach((link) => {
    link.classList.toggle("active", link.dataset.page === page);
  });

  if (page === "library") {
    currentPage = mountLibraryPage(app, { onOpen: showDetails });
    await currentPage.render();
    return;
  }

  currentPage = mountDiscoverPage(app, { onOpen: showDetails });
  const query = searchInput.value.trim();
  if (query) await currentPage.search(query);
  else await currentPage.load();
}

document.querySelector("#close-dialog").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});
searchInput.addEventListener("keydown", async (event) => {
  if (event.key !== "Enter") return;
  if (location.hash !== "#discover") {
    location.hash = "#discover";
  } else {
    await currentPage?.search(searchInput.value);
  }
});
searchInput.addEventListener("search", () => {
  if (!searchInput.value && location.hash !== "#library") currentPage?.load();
});
window.addEventListener("hashchange", navigate);

if (!location.hash) history.replaceState(null, "", "#discover");
await updateSavedCount();
await navigate();
