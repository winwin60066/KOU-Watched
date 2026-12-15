import {
  deleteEntry,
  deleteReservation,
  getEntries,
  getFollowedPeople,
  getReservations,
  saveEntry,
  saveReservation,
} from "../lib/storage.js";
import { requestTmdb } from "../lib/tmdb.js";
import { escapeHtml } from "../lib/text.js";
import { showToast } from "../lib/toast.js";
import { titleOf, yearOf, posterOf, keyOf, formatDate, tmdbTypeOf } from "../lib/media.js";
import { getLanguage, getTmdbLanguage, t } from "../lib/i18n.js";
import { toggleFollowPerson } from "../lib/tracking.js";

const statusKeys = {
  watchlist: "wantToWatch",
  watching: "statWatching",
  completed: "statFinished",
  dropped: "dropped",
};

function displayDate(value) {
  return formatDate(value) || t("unknownDate");
}

function todayAsDateInput() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function renderCastCards(people) {
  return people.map((person) => {
    const name = person.name || t("untitled");
    const image = person.profile_path
      ? `<img src="https://image.tmdb.org/t/p/w185${escapeHtml(person.profile_path)}" alt="${escapeHtml(t("castPhotoAlt", { name }))}" loading="lazy" />`
      : `<span class="cast-avatar-placeholder" aria-hidden="true">${escapeHtml(name.slice(0, 1))}</span>`;
    const personId = /^\d+$/.test(String(person.id || "")) ? String(person.id) : "";
    return `<button class="cast-card" type="button" data-person-id="${personId}" data-copy-name="${escapeHtml(name)}" title="${escapeHtml(t("actorDetailsHint"))}" aria-label="${escapeHtml(t("actorDetailsHintFor", { name }))}" ${personId ? "" : "disabled"}>
      ${image}<span class="cast-name">${escapeHtml(name)}</span>
    </button>`;
  }).join("");
}

function renderFollowButton(person, role) {
  if (!/^\d+$/.test(String(person.id || ""))) return escapeHtml(person.name || t("untitled"));
  const safePerson = {
    id: String(person.id),
    name: person.name || "",
    profile_path: person.profile_path || "",
    known_for_department: person.known_for_department || "",
  };
  return `<button class="follow-person-button" type="button" data-follow-person data-person-id="${escapeHtml(safePerson.id)}" data-person-name="${escapeHtml(safePerson.name)}" data-person-role="${role}">${escapeHtml(safePerson.name)} · ${t("follow")}</button>`;
}

function followRole(person) {
  if (person.known_for_department === "Directing") return "director";
  if (person.known_for_department === "Writing") return "writer";
  return "actor";
}

function bindFollowButtons(container, peopleById) {
  const buttons = [...container.querySelectorAll("[data-follow-person]")];
  if (!buttons.length) return;
  buttons.forEach((button) => {
    button.disabled = true;
  });
  getFollowedPeople().then((follows) => {
    const followedIds = new Set(follows.map((follow) => follow.personId));
    buttons.forEach((button) => {
      button.dataset.following = String(followedIds.has(button.dataset.personId));
      button.textContent = `${button.dataset.personName} · ${t(button.dataset.following === "true" ? "unfollow" : "follow")}`;
      button.disabled = false;
    });
  }).catch((error) => {
    buttons.forEach((button) => {
      button.disabled = false;
    });
    showToast(error.message);
  });
  buttons.forEach((button) => button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const person = peopleById.get(button.dataset.personId) || {
        id: button.dataset.personId,
        name: button.dataset.personName,
      };
      const following = await toggleFollowPerson(person, button.dataset.personRole);
      button.dataset.following = String(following);
      button.textContent = `${button.dataset.personName} · ${t(following ? "unfollow" : "follow")}`;
    } catch (error) {
      showToast(error.message);
    } finally {
      button.disabled = false;
    }
  }));
}

function renderActorCredits(credits, showAll = false) {
  const cast = (credits || [])
    .filter((credit) => ["movie", "tv"].includes(credit.media_type) && credit.id && titleOf(credit, credit.media_type))
    .sort((a, b) => {
      const dateA = a.release_date || a.first_air_date || "";
      const dateB = b.release_date || b.first_air_date || "";
      return dateB.localeCompare(dateA) || (b.popularity || 0) - (a.popularity || 0);
    })
  if (!cast.length) return `<p class="actor-no-credits">${t("noActorCredits")}</p>`;
  const visibleCredits = showAll ? cast : cast.slice(0, 24);
  const cards = visibleCredits.map((credit) => {
    const type = credit.media_type;
    const title = titleOf(credit, type);
    const poster = posterOf(credit);
    const year = yearOf(credit, type);
    const role = credit.character || credit.episode_count
      ? credit.character || t("actorEpisodeCount", { count: credit.episode_count })
      : "";
    return `<button class="actor-credit" type="button" data-media-key="${escapeHtml(keyOf(credit, type))}" aria-label="${escapeHtml(`${title}${year ? ` (${year})` : ""}`)}">
      <span class="actor-credit-poster">${poster
        ? `<img src="${poster}" alt="" loading="lazy" />`
        : `<span class="poster-placeholder"><span>K</span></span>`}</span>
      <span class="actor-credit-title">${escapeHtml(title)}</span>
      <span class="actor-credit-meta">${year ? escapeHtml(year) : ""}${year ? " · " : ""}${t(type === "tv" ? "tv" : "movie")}</span>
      ${role ? `<span class="actor-credit-role">${escapeHtml(role)}</span>` : ""}
    </button>`;
  }).join("");
  return `${cards}${cast.length > 24
    ? `<button class="actor-credits-toggle" type="button" data-show-all aria-expanded="${showAll}">${t(showAll ? "showFewerCredits" : "showAllCredits", { count: cast.length })}</button>`
    : ""}`;
}

function renderActorDetails(dialog, container, person, restoreDetails, onChange) {
  const name = person.name || t("untitled");
  const departmentKeys = {
    Acting: "departmentActing",
    Directing: "departmentDirecting",
    Writing: "departmentWriting",
    Production: "departmentProduction",
    Camera: "departmentCamera",
    Editing: "departmentEditing",
    Sound: "departmentSound",
    Art: "departmentArt",
    Crew: "departmentCrew",
  };
  const department = person.known_for_department;
  const departmentLabel = departmentKeys[department] ? t(departmentKeys[department]) : department;
  const profile = person.profile_path
    ? `<img src="https://image.tmdb.org/t/p/w342${escapeHtml(person.profile_path)}" alt="${escapeHtml(t("castPhotoAlt", { name }))}" />`
    : `<div class="actor-profile-placeholder">${escapeHtml(name.slice(0, 1))}</div>`;
  const facts = [
    department && `<div><span>${t("knownFor")}</span><strong>${escapeHtml(departmentLabel)}</strong></div>`,
    person.birthday && `<div><span>${t("born")}</span><strong>${escapeHtml(person.birthday)}</strong></div>`,
    person.deathday && `<div><span>${t("died")}</span><strong>${escapeHtml(person.deathday)}</strong></div>`,
  ].filter(Boolean).join("");
  const biography = person.biography?.trim() || t("noActorBiography");
  const credits = [
    ...(person.combined_credits?.cast || []),
    ...(person.combined_credits?.crew || []),
  ].filter((credit, index, all) =>
    all.findIndex((other) =>
      other.media_type === credit.media_type && other.id === credit.id) === index);

  container.innerHTML = `
    <div class="actor-profile">
      <button class="actor-back-button" type="button" id="actor-back">← ${t("backToTitle")}</button>
      <div class="actor-profile-header">
        <div class="actor-profile-photo">${profile}</div>
        <div class="actor-profile-info">
          <p class="eyebrow">${t("actorProfile")}</p>
          <h2>${escapeHtml(name)}</h2>
          ${renderFollowButton(person, followRole(person))}
          <div class="actor-facts">${facts || `<span>${t("unknownInfo")}</span>`}</div>
          <p class="actor-biography">${escapeHtml(biography)}</p>
        </div>
      </div>
      <section class="actor-filmography">
        <div class="actor-filmography-heading"><h3>${t("filmography")}</h3><span>${credits.length}</span></div>
        <div class="actor-credit-grid">${renderActorCredits(credits)}</div>
      </section>
    </div>`;
  container.querySelector("#actor-back").addEventListener("click", restoreDetails);
  bindFollowButtons(container, new Map([[String(person.id), person]]));
  let showAllCredits = false;
  const creditGrid = container.querySelector(".actor-credit-grid");
  creditGrid.addEventListener("click", (event) => {
    if (event.target.closest("[data-show-all]")) {
      showAllCredits = !showAllCredits;
      creditGrid.innerHTML = renderActorCredits(credits, showAllCredits);
      return;
    }
    const credit = event.target.closest("[data-media-key]");
    if (credit) {
      const restoreCredits = () =>
        renderActorDetails(dialog, container, person, restoreDetails, onChange);
      void openDetails(dialog, container, credit.dataset.mediaKey, onChange, restoreCredits);
    }
  });
}

async function openActorDetails(dialog, container, personId, restoreDetails, onChange) {
  container.innerHTML = `<div class="detail-loading"><span class="spinner"></span> ${t("actorDetailsLoading")}</div>`;
  dialog.scrollTop = 0;
  try {
    const person = await requestTmdb({ operation: "person", id: String(personId) });
    renderActorDetails(dialog, container, person, restoreDetails, onChange);
  } catch (error) {
    container.innerHTML = `<div class="detail-error"><h2>${t("actorDetailsError")}</h2><p>${escapeHtml(error.message)}</p><button class="button button-primary" id="actor-back" type="button">${t("backToTitle")}</button></div>`;
    container.querySelector("#actor-back").addEventListener("click", restoreDetails);
  }
}

export async function openPersonDetails(dialog, container, personId, onChange) {
  if (!dialog.open) dialog.showModal();
  await openActorDetails(dialog, container, String(personId), () => dialog.close(), onChange);
}

async function copyActorName(name) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(name);
    } else {
      throw new Error("Clipboard API unavailable");
    }
  } catch {
    const activeElement = document.activeElement;
    const input = document.createElement("textarea");
    input.value = name;
    input.setAttribute("readonly", "");
    input.style.position = "fixed";
    input.style.opacity = "0";
    let copied = false;
    try {
      (document.querySelector("dialog[open]") || document.body).append(input);
      input.select();
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    } finally {
      input.remove();
      if (activeElement instanceof HTMLElement) activeElement.focus();
    }
    if (!copied) {
      showToast(t("actorCopyFailed"));
      return;
    }
  }
  showToast(t("actorCopied", { name }));
}

export async function openDetails(dialog, container, key, onChange, onSaved) {
  const [type, first, second] = String(key).split(":");
  const tmdbType = type === "anime" ? first : type;
  const id = type === "anime" ? second : first;
  if (!["movie", "tv", "anime"].includes(type) || !["movie", "tv"].includes(tmdbType) || !/^\d+$/.test(id || "")) return;
  container.innerHTML = `<div class="detail-loading"><span class="spinner"></span> ${t("detailsLoading")}</div>`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  try {
    const [media, entries] = await Promise.all([
      requestTmdb({ operation: "details", type: tmdbType, id }),
      getEntries(),
    ]);
    const typedMedia = type === "anime" ? { ...media, media_type: tmdbType } : media;
    renderDetails(dialog, container, typedMedia, type, entries.find((entry) => entry.key === key), onChange, onSaved);
  } catch (error) {
    container.innerHTML = `<div class="detail-error"><h2>${t("detailsError")}</h2><p>${escapeHtml(error.message)}</p></div>`;
  }
}

function renderDetails(dialog, container, media, type, saved, onChange, onSaved) {
  const tmdbType = tmdbTypeOf(media, type);
  const typeLabel = type === "anime" ? t("animeShow") : tmdbType === "tv" ? t("tvShow") : t("movie");
  const title = titleOf(media, type) || t("untitled");
  const originalTitle = getLanguage() === "zh"
    ? media.original_title || media.original_name || ""
    : "";
  const poster = posterOf(media, "w780");
  const noInfo = t("unknownInfo");
  const cast = (media.credits?.cast || []).filter((person) => person.name);
  const crew = media.credits?.crew || [];
  const directors = crew.filter((person) =>
    person.job === "Director" || (tmdbType === "tv" && person.job === "Series Director"))
    .slice(0, 3);
  const writers = crew.filter((person) =>
    ["Writer", "Screenplay", "Teleplay", "Story"].includes(person.job))
    .slice(0, 4);
  const peopleById = new Map([...directors, ...writers].map((person) => [String(person.id), person]));
  const renderCreditPeople = (people, role) => people.length
    ? people.map((person) => `<span class="credit-person">${renderFollowButton(person, role)}</span>`).join("")
    : escapeHtml(noInfo);
  const genres = (media.genres || [])
    .map((genre) => `<span class="genre-chip">${escapeHtml(genre.name)}</span>`).join("");
  const savedAt = saved?.savedAt || saved?.createdAt || saved?.updatedAt;

  container.innerHTML = `
    <div class="detail-backdrop">
      <div class="detail-layout">
        <div class="detail-poster">${poster
          ? `<img src="${poster}" alt="${escapeHtml(title)} poster" />`
          : `<div class="poster-placeholder"><span>K</span></div>`}</div>
        <div class="detail-info">
          <div class="detail-type">${typeLabel} <span>·</span> ${yearOf(media, type) || t("yearUnknown")}</div>
          <h2>${escapeHtml(title)} ${originalTitle && originalTitle !== title
            ? `<span class="original-title">${escapeHtml(originalTitle)}</span>`
            : ""}</h2>
          <div class="detail-pills"><span class="tmdb-score">★ ${media.vote_average ? Number(media.vote_average).toFixed(1) : "—"} ${t("tmdbScore")}</span>${genres}</div>
          <p class="detail-overview">${escapeHtml(media.overview || t("noOverview"))}</p>
          ${tmdbType === "tv" ? `<button class="button button-primary reserve-premiere hidden" id="reserve-premiere" type="button"></button>` : ""}
          <div class="credits-grid">
            <div><span>${t("director")}</span><strong class="credit-people">${renderCreditPeople(directors, "director")}</strong></div>
            <div><span>${t("writer")}</span><strong class="credit-people">${renderCreditPeople(writers, "writer")}</strong></div>
            <div class="cast-row">
              <button id="cast-toggle" class="cast-toggle" type="button" aria-expanded="false" aria-controls="cast-members">
                <span>${t("castCount", { count: cast.length })}</span><span class="cast-toggle-icon" aria-hidden="true">⌄</span>
              </button>
              <p class="cast-copy-hint">${t("castCopyHint")}</p>
              <div id="cast-members" class="cast-members">${cast.length
                ? renderCastCards(cast.slice(0, 5))
                : `<span class="cast-empty">${escapeHtml(noInfo)}</span>`}</div>
            </div>
            ${tmdbType === "tv"
              ? `<div><span>${t("tv")}</span><strong>${t("seasonsEpisodes", { seasons: media.number_of_seasons || "—", episodes: media.number_of_episodes || "—" })}</strong></div>`
              : `<div><span>${t("runtime")}</span><strong>${media.runtime ? t("runtimeMinutes", { value: media.runtime }) : noInfo}</strong></div>`}
          </div>
        </div>
      </div>
    </div>
    <form id="collection-form" class="collection-form">
      <div class="form-heading">
        <div><p class="eyebrow">${t("myViewingRecord")}</p><h3>${saved ? t("updateTitle") : t("addToListTitle")}</h3></div>
        ${saved ? `<span class="status-pill">${t(statusKeys[saved.status] || "wantToWatch")}</span>` : ""}
      </div>
      ${saved ? `<div class="record-dates">
        <span>${t("favoriteDate")} <strong>${displayDate(savedAt)}</strong></span>
        ${saved.completedDate ? `<span>${t("finishedDate")} <strong>${displayDate(saved.completedDate)}</strong></span>` : ""}
      </div>` : ""}
      <div class="form-grid">
        <label>${t("status")}<select name="status">
          ${Object.entries(statusKeys).map(([value, key]) =>
            `<option value="${value}" ${(saved?.status || "watchlist") === value ? "selected" : ""}>${t(key)}</option>`).join("")}
        </select></label>
        ${tmdbType === "tv"
          ? `<label>${t("season")}<input name="season" type="number" min="0" placeholder="1" value="${saved?.season || ""}" /></label>
             <label>${t("episode")}<input name="episode" type="number" min="0" placeholder="3" value="${saved?.episode || ""}" /></label>`
          : `<label>${t("minutes")}<input name="minutes" type="number" min="0" max="${media.runtime || ""}" placeholder="45" value="${saved?.minutes || ""}" /></label>`}
        <label>${t("watchedDate")}<input name="watchedDate" type="date" value="${escapeHtml(saved?.watchedDate || "")}" /></label>
        <label>${t("completedDate")}<input name="completedDate" type="date" value="${escapeHtml(saved?.completedDate || "")}" /></label>
        <label>${t("platform")}<input name="platform" type="text" maxlength="80" placeholder="${t("platformPlaceholder")}" value="${escapeHtml(saved?.platform || "")}" /></label>
        <label class="rating-field">${t("rating")}<select name="rating">
          <option value="">${t("notRated")}</option>
          ${[5, 4, 3, 2, 1].map((rating) =>
            `<option value="${rating}" ${Number(saved?.rating) === rating ? "selected" : ""}>${"★".repeat(rating)}${"☆".repeat(5 - rating)}　${t("stars", { value: rating })}</option>`).join("")}
        </select></label>
      </div>
      <div class="form-actions">
        ${saved ? `<button type="button" class="remove-button" id="remove-entry">${t("removeFromList")}</button>` : ""}
        <button type="submit" class="button button-primary save-button">${saved ? t("saveRecord") : t("addToFavorites")}</button>
      </div>
    </form>`;

  bindFollowButtons(container, peopleById);
  if (tmdbType === "tv") void bindReservationButton(container, media);

  const castToggle = container.querySelector("#cast-toggle");
  const castMembers = container.querySelector("#cast-members");
  let castExpanded = false;
  castToggle.addEventListener("click", () => {
    castExpanded = !castExpanded;
    castToggle.setAttribute("aria-expanded", String(castExpanded));
    castMembers.innerHTML = renderCastCards(castExpanded ? cast : cast.slice(0, 5));
  });
  let pressTimer;
  let longPressedActor;
  castMembers.addEventListener("pointerdown", (event) => {
    const actor = event.target.closest("[data-copy-name]");
    if (!actor) return;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      longPressedActor = actor;
      void copyActorName(actor.dataset.copyName);
    }, 550);
  });
  for (const eventName of ["pointerup", "pointerleave", "pointercancel"]) {
    castMembers.addEventListener(eventName, () => clearTimeout(pressTimer));
  }

  function isUpcomingDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    return value > today;
  }

  async function bindReservationButton(container, media) {
    const button = container.querySelector("#reserve-premiere");
    if (!button) return;
    const key = keyOf(media, "tv");
    try {
      const reservations = await getReservations();
      const existing = reservations.find((reservation) => reservation.key === key);
      if (!existing && media.first_air_date && !isUpcomingDate(media.first_air_date)) return;
      button.classList.remove("hidden");
      button.textContent = t(existing ? "cancelPremiereReminder" : "reservePremiere");
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          if (existing) {
            await deleteReservation(key);
            showToast(t("premiereReminderCancelled"));
          } else {
            await saveReservation({
              key,
              type: "tv",
              media: { ...media, media_type: "tv" },
              premiereDate: media.first_air_date || "",
              reminded: false,
              updatedAt: Date.now(),
            });
            showToast(t("premiereReminderSaved"));
          }
          await bindReservationButton(container, media);
        } catch (error) {
          showToast(error.message);
        } finally {
          button.disabled = false;
        }
      }, { once: true });
    } catch (error) {
      showToast(error.message);
    }
  }
  castMembers.addEventListener("contextmenu", (event) => {
    if (event.target.closest("[data-copy-name]")) event.preventDefault();
  });
  castMembers.addEventListener("click", (event) => {
    const actor = event.target.closest("[data-copy-name]");
    if (!actor) return;
    if (longPressedActor === actor) {
      longPressedActor = null;
      event.preventDefault();
      return;
    }
    const personId = actor.dataset.personId;
    if (personId && /^\d+$/.test(personId)) {
      void openActorDetails(dialog, container, personId, () =>
        renderDetails(dialog, container, media, type, saved, onChange), onChange);
    }
  });

  const form = container.querySelector("#collection-form");
  const statusInput = form.querySelector('[name="status"]');
  const completedDateInput = form.querySelector('[name="completedDate"]');
  let previousStatus = statusInput.value;
  statusInput.addEventListener("change", () => {
    if (statusInput.value === "completed" && previousStatus !== "completed") {
      completedDateInput.value = todayAsDateInput();
    }
    previousStatus = statusInput.value;
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const value = (name) => String(formData.get(name) || "").trim();
    const entry = {
      key: keyOf(media, type),
      type,
      media: { ...media, _kou_watched_language: getTmdbLanguage() },
      savedAt: saved?.savedAt || saved?.createdAt || saved?.updatedAt || Date.now(),
      status: value("status"),
      season: Number(value("season")) || 0,
      episode: Number(value("episode")) || 0,
      minutes: Number(value("minutes")) || 0,
      watchedDate: value("watchedDate"),
      completedDate: value("completedDate"),
      platform: value("platform"),
      rating: Number(value("rating")) || 0,
      updatedAt: Date.now(),
    };
    try {
      await saveEntry(entry);
      showToast(t("savedToast"));
      if (onSaved) await onSaved();
      else renderDetails(dialog, container, media, type, entry, onChange);
      await onChange();
    } catch (error) {
      showToast(t("saveFailed", { error: error.message }));
    }
  });

  container.querySelector("#remove-entry")?.addEventListener("click", async () => {
    try {
      await deleteEntry(keyOf(media, type));
      showToast(t("removedToast"));
      dialog.close();
      await onChange();
    } catch (error) {
      showToast(t("removeFailed", { error: error.message }));
    }
  });
}
