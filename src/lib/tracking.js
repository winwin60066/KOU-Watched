import {
  deleteFollowedPerson,
  getFollowedPeople,
  getNotifications,
  getReservations,
  saveFollowedPerson,
  saveNotifications,
  saveReservation,
} from "./storage.js";
import { requestTmdb } from "./tmdb.js";

function getWorks(person) {
  const works = [
    ...(person.combined_credits?.cast || []),
    ...(person.combined_credits?.crew || []),
  ];
  const seen = new Set();
  return works.filter((work) => {
    if (!["movie", "tv"].includes(work.media_type) || work.id == null) return false;
    const key = `${work.media_type}:${work.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function toggleFollowPerson(person, role = "actor") {
  const personId = String(person.id || "");
  if (!/^\d+$/.test(personId)) throw new Error("无法关注缺少有效 TMDB 编号的人物。");
  const follows = await getFollowedPeople();
  const existing = follows.find((follow) => follow.personId === personId);
  if (existing) {
    await deleteFollowedPerson(personId);
    return false;
  }
  await saveFollowedPerson({
    personId,
    person: {
      id: personId,
      name: person.name || "",
      profile_path: person.profile_path || "",
      known_for_department: person.known_for_department || "",
    },
    roles: [role],
    knownCredits: [],
    initialized: false,
    followedAt: new Date().toISOString(),
  });
  window.dispatchEvent(new CustomEvent("kou-watched-follow-change"));
  return true;
}

function mediaKey(work) {
  return `${work.media_type}:${work.id}`;
}

function futureDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  return value > todayKey;
}

async function checkFollow(follow) {
  const personData = await requestTmdb({ operation: "person", id: follow.personId });
  const works = getWorks(personData);
  const currentKeys = [...new Set(works.map(mediaKey))];
  if (!follow.initialized) {
    const upcomingNotifications = works
      .filter((work) => futureDate(work.release_date || work.first_air_date))
      .sort((a, b) =>
        (a.release_date || a.first_air_date).localeCompare(b.release_date || b.first_air_date))
      .slice(0, 5)
      .map((work) => ({
        id: `work:${follow.personId}:${mediaKey(work)}`,
        kind: "upcoming_work",
        person: follow.person,
        media: work,
        createdAt: new Date().toISOString(),
        readAt: null,
      }));
    return {
      followUpdate: {
      ...follow,
      person: {
        ...follow.person,
        name: personData.name || follow.person.name,
        profile_path: personData.profile_path || follow.person.profile_path,
      },
      knownCredits: currentKeys,
      initialized: true,
      },
      notifications: upcomingNotifications,
    };
  }

  const known = new Set(follow.knownCredits || []);
  const newWorks = works.filter((work) => !known.has(mediaKey(work)));
  const createdAt = new Date().toISOString();
  const notifications = newWorks.map((work) => ({
    id: `work:${follow.personId}:${mediaKey(work)}`,
    kind: futureDate(work.release_date || work.first_air_date) ? "upcoming_work" : "new_work",
    person: follow.person,
    media: work,
    createdAt,
    readAt: null,
  }));
  return {
    followUpdate: {
    ...follow,
    person: {
      ...follow.person,
      name: personData.name || follow.person.name,
      profile_path: personData.profile_path || follow.person.profile_path,
    },
    knownCredits: [...new Set([...known, ...currentKeys])],
    initialized: true,
    },
    notifications,
  };
}

async function checkReservation(reservation, existingNotifications) {
  if (reservation.reminded) return { notifications: [], reservationUpdate: null };
  const media = await requestTmdb({
    operation: "media",
    type: "tv",
    id: String(reservation.media.id),
  });
  const premiereDate = media.first_air_date || reservation.premiereDate || "";
  const updated = {
    ...reservation,
    media: { ...reservation.media, ...media, media_type: "tv" },
    premiereDate,
    updatedAt: Date.now(),
  };
  if (!premiereDate || futureDate(premiereDate)) {
    return { notifications: [], reservationUpdate: updated };
  }

  updated.reminded = true;
  const id = `premiere:${reservation.key}`;
  return {
    reservationUpdate: updated,
    notifications: existingNotifications.has(id) ? [] : [{
      id,
      kind: "premiere",
      media: updated.media,
      createdAt: new Date().toISOString(),
      readAt: null,
    }],
  };
}

export async function checkActivity() {
  const [follows, reservations, notifications] = await Promise.all([
    getFollowedPeople(),
    getReservations(),
    getNotifications(),
  ]);
  const existingIds = new Set(notifications.map((notification) => notification.id));
  const discovered = [];
  const followUpdates = [];
  const reservationUpdates = [];
  const errors = [];

  for (let index = 0; index < follows.length; index += 3) {
    const results = await Promise.allSettled(
      follows.slice(index, index + 3).map(checkFollow),
    );
    results.forEach((result) => {
      if (result.status === "fulfilled") {
        discovered.push(...result.value.notifications);
        followUpdates.push(result.value.followUpdate);
      }
      else errors.push(result.reason);
    });
  }
  for (const reservation of reservations) {
    try {
      const result = await checkReservation(reservation, existingIds);
      discovered.push(...result.notifications);
      if (result.reservationUpdate) reservationUpdates.push(result.reservationUpdate);
    } catch (error) {
      errors.push(error);
    }
  }

  const unique = discovered.filter((notification) => !existingIds.has(notification.id));
  await saveNotifications(unique);
  for (const follow of followUpdates) await saveFollowedPerson(follow);
  for (const reservation of reservationUpdates) await saveReservation(reservation);
  return { added: unique.length, errors };
}
