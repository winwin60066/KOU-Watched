import { getNotifications, markNotificationsRead } from "../lib/storage.js";
import { keyOf, titleOf } from "../lib/media.js";
import { escapeHtml } from "../lib/text.js";
import { getLanguage, t } from "../lib/i18n.js";
import { showToast } from "../lib/toast.js";

export function mountNotifications(dialog, { onOpen }) {
  const list = dialog.querySelector("#notification-list");
  const count = document.querySelector("#notification-count");
  const markAllButton = dialog.querySelector("#mark-all-notifications");

  async function refreshCount() {
    try {
      const notifications = await getNotifications();
      const unread = notifications.filter((notification) => !notification.readAt).length;
      count.textContent = unread > 99 ? "99+" : String(unread);
      count.classList.toggle("hidden", unread === 0);
    } catch (error) {
      showToast(error.message);
    }
  }

  async function render() {
    const notifications = await getNotifications();
    list.innerHTML = notifications.length
      ? notifications.map((notification) => {
        const type = notification.media.media_type || "tv";
        const title = titleOf(notification.media, type) || t("untitled");
        const message = notification.kind === "premiere"
          ? t("premiereNotification", { title, date: notification.media.first_air_date || "" })
          : notification.kind === "upcoming_work"
            ? t("upcomingWorkNotification", {
              person: notification.person?.name || "",
              title,
              date: notification.media.release_date || notification.media.first_air_date || "",
            })
            : t("newWorkNotification", {
              person: notification.person?.name || "",
              title,
            });
        const date = notification.media.release_date || notification.media.first_air_date;
        const mediaKey = keyOf(notification.media, type);
        return `<button class="notification-item${notification.readAt ? "" : " unread"}" type="button" data-notification-id="${escapeHtml(notification.id)}" data-media-key="${escapeHtml(mediaKey)}">
          <span class="notification-message">${escapeHtml(message)}</span>
          <span class="notification-meta">${t(type === "tv" ? "tv" : "movie")}${date ? ` · ${escapeHtml(date.slice(0, 4))}` : ""} · ${escapeHtml(new Intl.DateTimeFormat(getLanguage() === "en" ? "en-US" : "zh-CN", { dateStyle: "medium" }).format(new Date(notification.createdAt)))}</span>
        </button>`;
      }).join("")
      : `<p class="notification-empty">${t("noNotifications")}</p>`;
    markAllButton.disabled = !notifications.some((notification) => !notification.readAt);
    await refreshCount();
  }

  list.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-notification-id]");
    if (!button) return;
    try {
      await markNotificationsRead([button.dataset.notificationId]);
      await refreshCount();
      dialog.close();
      onOpen(button.dataset.mediaKey);
    } catch (error) {
      showToast(error.message);
    }
  });
  markAllButton.addEventListener("click", async () => {
    try {
      const notifications = await getNotifications();
      await markNotificationsRead(
        notifications.filter((notification) => !notification.readAt).map((notification) => notification.id),
      );
      await render();
    } catch (error) {
      showToast(error.message);
    }
  });

  return {
    refreshCount,
    async open() {
      try {
        await render();
        dialog.showModal();
      } catch (error) {
        showToast(error.message);
      }
    },
  };
}
