import {
  getEntries,
  getLocalCollections,
  getLocalEntries,
  getLocalTrackingCounts,
  migrateLocalCollections,
  migrateLocalEntries,
  migrateLocalTracking,
} from "./lib/storage.js";
import { getSession, initializeAuth, isAuthenticated, onAuthChange, signIn, signOut, signUp } from "./lib/auth.js";
import { getSupabaseSettings } from "./lib/supabase.js";
import { showToast } from "./lib/toast.js";
import { applyStaticTranslations, getLanguage, setLanguage, t } from "./lib/i18n.js";
import { mountDiscoverPage } from "./pages/discover.js";
import { mountLibraryPage } from "./pages/library.js";
import { openDetails, openPersonDetails } from "./pages/details.js";
import { mountNotifications } from "./pages/notifications.js";
import { checkActivity } from "./lib/tracking.js";

const app = document.querySelector("#app-main");
const dialog = document.querySelector("#detail-dialog");
const detailContent = document.querySelector("#detail-content");
const searchInput = document.querySelector("#search-input");
const accountDialog = document.querySelector("#account-dialog");
const notificationsDialog = document.querySelector("#notifications-dialog");
const authForm = document.querySelector("#auth-form");
const appLayout = document.querySelector(".app-layout");
const menuToggle = document.querySelector("#menu-toggle");
const sidebarScrim = document.querySelector("#sidebar-scrim");
const zoomInput = document.querySelector("#zoom-level");
const zoomValue = document.querySelector("#zoom-value");
const zoomContent = document.querySelector("#zoom-content");
const zoomPreferenceKey = "kou-watched-page-zoom";
let currentPage;
let authMode = "login";
let currentPageZoom = 1;
let lastActivityCheck = 0;
const notificationCenter = mountNotifications(notificationsDialog, { onOpen: showDetails });

function updateZoomLayoutHeight() {
  zoomContent.style.marginBottom = `${(currentPageZoom - 1) * zoomContent.offsetHeight}px`;
}

new ResizeObserver(updateZoomLayoutHeight).observe(zoomContent);

function getAutomaticZoom() {
  const width = window.innerWidth;
  if (width <= 620) return 1;
  return 1.2;
}

function updatePageZoom() {
  const storedPreference = localStorage.getItem(zoomPreferenceKey) || "auto";
  const preference = storedPreference === "auto" ||
    (Number(storedPreference) >= 80 && Number(storedPreference) <= 140 &&
      Number(storedPreference) % 5 === 0)
    ? storedPreference
    : "auto";
  const isAutomatic = preference === "auto";
  const scale = isAutomatic ? getAutomaticZoom() : Number(preference) / 100;
  currentPageZoom = scale;
  zoomContent.style.transform = `scale(${scale})`;
  zoomContent.style.transformOrigin = "top left";
  zoomContent.style.width = `${100 / scale}%`;
  updateZoomLayoutHeight();
  const percentage = Math.round(scale * 100);
  zoomInput.value = String(percentage);
  zoomValue.textContent = isAutomatic
    ? t("zoomAutoValue", { value: percentage })
    : t("zoomValue", { value: percentage });
  zoomInput.setAttribute("aria-valuetext", t("zoomValue", { value: percentage }));
}

function closeSidebar() {
  if (window.matchMedia("(max-width: 620px)").matches) {
    appLayout.classList.remove("sidebar-open");
  } else {
    appLayout.classList.add("sidebar-collapsed");
  }
  sidebarScrim.hidden = true;
  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.setAttribute("aria-label", t("openMenu"));
}

document.querySelector("#sidebar-close").addEventListener("click", closeSidebar);
menuToggle.addEventListener("click", () => {
  const isMobile = window.matchMedia("(max-width: 620px)").matches;
  if (isMobile) {
    appLayout.classList.remove("sidebar-collapsed");
    appLayout.classList.toggle("sidebar-open");
    sidebarScrim.hidden = !appLayout.classList.contains("sidebar-open");
  } else {
    appLayout.classList.remove("sidebar-open");
    sidebarScrim.hidden = true;
    appLayout.classList.toggle("sidebar-collapsed");
  }
  const isOpen = isMobile
    ? appLayout.classList.contains("sidebar-open")
    : !appLayout.classList.contains("sidebar-collapsed");
  menuToggle.setAttribute("aria-expanded", String(isOpen));
  menuToggle.setAttribute("aria-label", t(isOpen ? "closeMenu" : "openMenu"));
});
sidebarScrim.addEventListener("click", closeSidebar);
document.querySelectorAll(".site-nav .nav-link").forEach((link) =>
  link.addEventListener("click", () => {
    if (window.matchMedia("(max-width: 620px)").matches) closeSidebar();
  }));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeSidebar();
});
zoomInput.addEventListener("input", () => {
  localStorage.setItem(zoomPreferenceKey, zoomInput.value);
  updatePageZoom();
});
document.querySelector("#zoom-auto").addEventListener("click", () => {
  localStorage.setItem(zoomPreferenceKey, "auto");
  updatePageZoom();
});
window.addEventListener("resize", () => {
  if ((localStorage.getItem(zoomPreferenceKey) || "auto") === "auto") updatePageZoom();
});

async function updateSavedCount() {
  const entries = await getEntries();
  document.querySelector("#saved-count").textContent = entries.length;
}

async function showDetails(key) {
  await openDetails(dialog, detailContent, key, async () => {
    await updateSavedCount();
    if (location.hash === "#library") await currentPage?.render();
  });
}

async function showPersonDetails(personId) {
  await openPersonDetails(dialog, detailContent, personId, async () => {
    await updateSavedCount();
    if (location.hash === "#library") await currentPage?.render();
  });
}

async function checkTrackedActivity() {
  lastActivityCheck = Date.now();
  try {
    const result = await checkActivity();
    await notificationCenter.refreshCount();
    if (result.added) showToast(t("activityFound", { count: result.added }));
    if (result.errors.length) showToast(t("activityCheckFailed", { count: result.errors.length }));
  } catch (error) {
    showToast(t("activityCheckFailedReason", { error: error.message }));
  }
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

  currentPage = mountDiscoverPage(app, { onOpen: showDetails, onOpenPerson: showPersonDetails });
  const query = searchInput.value.trim();
  if (query) await currentPage.search(query);
  else await currentPage.load();
}

function showAuthError(message) {
  const error = document.querySelector("#auth-error");
  error.textContent = message;
  error.classList.remove("hidden");
}

async function updateAccountDialog() {
  const authenticated = isAuthenticated();
  const forms = document.querySelector("#auth-forms");
  const accountSession = document.querySelector("#account-session");
  const error = document.querySelector("#auth-error");
  const button = document.querySelector("#account-button");
  const heading = document.querySelector("#account-heading");
  const message = document.querySelector("#account-message");
  error.classList.add("hidden");
  forms.classList.toggle("hidden", authenticated);
  accountSession.classList.toggle("hidden", !authenticated);

  if (!authenticated) {
    button.textContent = t("loginRegister");
    heading.textContent = authMode === "login" ? t("authTitle") : t("createAccount");
    document.querySelector(".auth-submit").textContent =
      authMode === "login" ? t("login") : t("createAccount");
    try {
      const settings = await getSupabaseSettings();
      message.textContent = settings
        ? t("authMessage")
        : t("authNotConfigured");
    } catch (configError) {
      message.textContent = configError.message;
    }
    return;
  }

  const email = getSession()?.user?.email || t("signedIn");
  button.textContent = email;
  heading.textContent = t("accountTitle");
  message.textContent = t("privateCloud");
  document.querySelector("#account-email").textContent = email;
  try {
    const localEntries = await getLocalEntries();
    const localCollections = await getLocalCollections();
    const trackingCounts = await getLocalTrackingCounts();
    const migrationPanel = document.querySelector("#migration-panel");
    const hasLocalData = localEntries.length || localCollections.length ||
      trackingCounts.follows || trackingCounts.notifications || trackingCounts.reservations;
    migrationPanel.classList.toggle("hidden", !hasLocalData);
    migrationPanel.querySelector("h3").textContent = t("migrateTitle");
    migrationPanel.querySelector("p").textContent = t("migrateHint", {
      count: localEntries.length,
      collections: localCollections.length,
      follows: trackingCounts.follows,
      notifications: trackingCounts.notifications,
      reservations: trackingCounts.reservations,
    });
    document.querySelector("#migrate-button").textContent = t("migrateButton");
    document.querySelector("#sign-out-button").textContent = t("signOut");
  } catch (migrationError) {
    showAuthError(migrationError.message);
  }
}

async function refreshCurrentPage() {
  await updateSavedCount();
  if (location.hash === "#library") await currentPage?.render();
}

document.querySelector("#account-button").addEventListener("click", async () => {
  await updateAccountDialog();
  accountDialog.showModal();
});
document.querySelector("#notifications-button").addEventListener("click", () => notificationCenter.open());
document.querySelector("#close-notifications-dialog").addEventListener("click", () => notificationsDialog.close());
notificationsDialog.addEventListener("click", (event) => {
  if (event.target === notificationsDialog) notificationsDialog.close();
});
document.querySelector("#close-account-dialog").addEventListener("click", () => accountDialog.close());
accountDialog.addEventListener("click", (event) => {
  if (event.target === accountDialog) accountDialog.close();
});
document.querySelectorAll("[data-auth-mode]").forEach((tab) => {
  tab.addEventListener("click", () => {
    authMode = tab.dataset.authMode;
    document.querySelectorAll("[data-auth-mode]").forEach((item) =>
      item.classList.toggle("selected", item === tab));
    document.querySelector("#account-heading").textContent =
      authMode === "login" ? t("login") : t("createAccount");
    document.querySelector("#auth-form [name='password']").autocomplete =
      authMode === "login" ? "current-password" : "new-password";
    document.querySelector(".auth-submit").textContent =
      authMode === "login" ? t("login") : t("createAccount");
    document.querySelector("#auth-error").classList.add("hidden");
  });
});
authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = authForm.querySelector('[type="submit"]');
  const data = new FormData(authForm);
  submit.disabled = true;
  try {
    if (authMode === "login") {
      await signIn(String(data.get("email")).trim(), String(data.get("password")));
      showToast(t("loginSuccess"));
      await updateAccountDialog();
      await refreshCurrentPage();
    } else {
      const result = await signUp(String(data.get("email")).trim(), String(data.get("password")));
      if (result.needsEmailConfirmation) {
        showAuthError(t("confirmEmail"));
      } else {
        showToast(t("registerSuccess"));
        await updateAccountDialog();
        await refreshCurrentPage();
      }
    }
  } catch (error) {
    showAuthError(error.message);
  } finally {
    submit.disabled = false;
  }
});
document.querySelector("#language-toggle").addEventListener("click", () => {
  setLanguage(getLanguage() === "en" ? "zh" : "en");
});
window.addEventListener("kou-watched-language-change", async () => {
  applyStaticTranslations();
  const sidebarOpen = window.matchMedia("(max-width: 620px)").matches
    ? appLayout.classList.contains("sidebar-open")
    : !appLayout.classList.contains("sidebar-collapsed");
  menuToggle.setAttribute("aria-expanded", String(sidebarOpen));
  menuToggle.setAttribute("aria-label", t(sidebarOpen ? "closeMenu" : "openMenu"));
  updatePageZoom();
  await updateAccountDialog();
  if (dialog.open) dialog.close();
  try {
    await navigate();
  } catch (error) {
    showToast(t("pageFailed", { error: error.message }));
  }
});
document.querySelector("#migrate-button").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const [count, collections, tracking] = await Promise.all([
      migrateLocalEntries(),
      migrateLocalCollections(),
      migrateLocalTracking(),
    ]);
    showToast(t("migrated", {
      count,
      collections,
      follows: tracking.follows,
      notifications: tracking.notifications,
      reservations: tracking.reservations,
    }));
    await updateAccountDialog();
    await refreshCurrentPage();
    await notificationCenter.refreshCount();
  } catch (error) {
    showAuthError(t("migrateFailed", { error: error.message }));
  } finally {
    button.disabled = false;
  }
});
document.querySelector("#sign-out-button").addEventListener("click", async () => {
  try {
    await signOut();
    accountDialog.close();
    showToast(t("signedOut"));
    await navigate();
    await updateAccountDialog();
  } catch (error) {
    showAuthError(error.message);
  }
});
onAuthChange(() => {
  updateAccountDialog().catch((error) => showToast(error.message));
  if (isAuthenticated()) void checkTrackedActivity();
  else void notificationCenter.refreshCount();
});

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
window.addEventListener("kou-watched-follow-change", () => void checkTrackedActivity());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && Date.now() - lastActivityCheck > 15 * 60 * 1000) {
    void checkTrackedActivity();
  }
});

if (!location.hash) history.replaceState(null, "", "#discover");
const authState = await initializeAuth();
applyStaticTranslations();
updatePageZoom();
try {
  await updateSavedCount();
} catch (error) {
  showToast(t("readFailed", { error: error.message }));
}
await updateAccountDialog();
try {
  await navigate();
} catch (error) {
  showToast(t("pageFailed", { error: error.message }));
}
void notificationCenter.refreshCount();
void checkTrackedActivity();
if (authState.error) showToast(authState.error);
