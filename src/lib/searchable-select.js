import { t } from "./i18n.js";

let nextListId = 0;

export function makeSearchableSelect(select) {
  const input = document.createElement("input");
  const list = document.createElement("datalist");
  const listId = `search-options-${nextListId++}`;
  input.type = "search";
  input.className = "filter-select searchable-select";
  input.placeholder = t("typeToSearch");
  input.setAttribute("list", listId);
  input.setAttribute("aria-label", select.getAttribute("aria-label") ||
    select.closest("label")?.querySelector("span")?.textContent || "");
  list.id = listId;
  select.before(input, list);
  select.hidden = true;

  function syncOptions() {
    list.innerHTML = [...select.options]
      .map((option) => `<option value="${option.textContent.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;")}"></option>`)
      .join("");
    input.disabled = select.disabled;
    input.value = select.options[select.selectedIndex]?.textContent || "";
  }

  function selectMatchingOption() {
    const match = [...select.options].find((option) => option.textContent === input.value);
    if (match) select.value = match.value;
    else if (!input.value.trim()) select.value = "";
    else return;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  input.addEventListener("input", selectMatchingOption);
  input.addEventListener("change", selectMatchingOption);
  input.addEventListener("blur", syncOptions);
  select.form?.addEventListener("reset", () => setTimeout(syncOptions, 0));
  new MutationObserver(syncOptions).observe(select, {
    attributes: true,
    childList: true,
    subtree: true,
  });
  syncOptions();
}
