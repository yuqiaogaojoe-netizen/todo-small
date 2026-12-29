/*
 * 每日待办的界面交互层：负责渲染、弹窗与事件处理。
 * 数据读写与校验规则集中在 todo-core.js，方便单独测试和维护。
 */
(function () {
  "use strict";

  var Core = window.TodoCore;
  if (!Core) {
    console.error("TodoCore 未加载，无法启动每日待办。");
    return;
  }

  function $(id) {
    return document.getElementById(id);
  }

  var els = {
    todayLabel: $("today-label"),
    quickAddForm: $("quick-add-form"),
    quickAddInput: $("quick-add-input"),
    quickAddError: $("quick-add-error"),
    openDetailAdd: $("open-detail-add"),
    activeList: $("active-list"),
    activeCount: $("active-count"),
    todaySummary: $("today-summary"),
    emptyState: $("empty-state"),
    completedToggle: $("show-completed-toggle"),
    completedCount: $("completed-count"),
    completedSection: $("completed-section"),
    completedList: $("completed-list"),
    completedEmpty: $("completed-empty"),
    itemTemplate: $("todo-item-template"),
    dialog: $("todo-dialog"),
    form: $("todo-form"),
    dialogTitle: $("todo-dialog-title"),
    dialogKicker: $("dialog-kicker"),
    contentInput: $("todo-content-input"),
    dueInput: $("todo-due-input"),
    priorityInput: $("todo-priority-input"),
    notesInput: $("todo-notes-input"),
    dueStatus: $("due-status"),
    priorityStatus: $("priority-status"),
    clearDueBtn: $("clear-due-btn"),
    clearPriorityBtn: $("clear-priority-btn"),
    formError: $("form-error"),
    closeDialogBtn: $("close-dialog-btn"),
    cancelDialogBtn: $("cancel-dialog-btn"),
    saveTodoBtn: $("save-todo-btn"),
    footerNote: document.querySelector(".page-footer p"),
  };

  var emptyTitle = els.emptyState.querySelector(".empty-title");
  var emptyDesc = els.emptyState.querySelector(".empty-desc");

  var data = Core.createEmptyState(Core.getDateKey(new Date()));
  var editingId = null;
  var showCompleted = false;
  var clearQuickAfterSave = false;

  function getStorage() {
    try {
      return window.localStorage;
    } catch (error) {
      return null;
    }
  }

  function persist() {
    var ok = Core.saveState(getStorage(), data);
    if (!ok && els.footerNote) {
      els.footerNote.textContent =
        "当前浏览器无法使用本地存储，刷新页面后数据可能丢失。请检查浏览器隐私设置。";
      els.footerNote.style.color = "var(--danger)";
    }
    return ok;
  }

  function updateDateHeader() {
    els.todayLabel.textContent = Core.getDateTitle(new Date());
  }

  /* ---------- 快捷输入 ---------- */

  function showQuickError(message) {
    els.quickAddError.textContent = message;
    els.quickAddError.hidden = false;
    els.quickAddInput.classList.add("has-error");
    els.quickAddInput.setAttribute("aria-invalid", "true");
  }

  function clearQuickError() {
    els.quickAddError.textContent = "";
    els.quickAddError.hidden = true;
    els.quickAddInput.classList.remove("has-error");
    els.quickAddInput.removeAttribute("aria-invalid");
  }

  function handleQuickAdd(event) {
    event.preventDefault();
    ensureToday();

    var content = els.quickAddInput.value.trim();
    if (!content) {
      showQuickError("请先写下要做的事。");
      els.quickAddInput.focus();
      return;
    }

    clearQuickError();
    try {
      data = Core.addTodo(data, { content: content }, new Date());
    } catch (error) {
      showQuickError(error.message || "添加失败，请重试。");
      return;
    }
    persist();
    render();
    els.quickAddInput.value = "";
    els.quickAddInput.focus();
  }

  /* ---------- 渲染列表 ---------- */

  function createTodoElement(item) {
    var fragment = els.itemTemplate.content.cloneNode(true);
    var li = fragment.querySelector(".todo-item");
    li.dataset.id = item.id;
    li.dataset.completed = item.completed ? "true" : "false";
    if (item.completed) {
      li.classList.add("is-completed");
    }

    var toggle = li.querySelector(".todo-toggle");
    toggle.checked = item.completed;
    toggle.setAttribute(
      "aria-label",
      (item.completed ? "恢复为未完成：" : "标记为完成：") + item.content
    );
    toggle.addEventListener("change", function () {
      handleToggle(item.id, toggle.checked);
    });

    li.querySelector(".todo-title").textContent = item.content;

    var dueChip = li.querySelector(".meta-due");
    var dueValue = dueChip.querySelector(".meta-value");
    dueChip.dataset.filled = item.dueTime ? "true" : "false";
    dueValue.textContent = item.dueTime || "未填写";
    dueValue.classList.toggle("is-empty", !item.dueTime);
    dueChip.setAttribute("aria-label", "截止时间：" + (item.dueTime || "未填写"));

    var priorityChip = li.querySelector(".meta-priority");
    var priorityValue = priorityChip.querySelector(".meta-value");
    if (item.priority) {
      priorityChip.dataset.priority = item.priority;
    } else {
      delete priorityChip.dataset.priority;
    }
    priorityValue.textContent = Core.PRIORITY_LABELS[item.priority] || "未填写";
    priorityValue.classList.toggle("is-empty", !item.priority);
    priorityChip.setAttribute(
      "aria-label",
      "重要程度：" + (Core.PRIORITY_LABELS[item.priority] || "未填写")
    );

    var notes = li.querySelector(".todo-notes");
    if (item.notes) {
      notes.textContent = item.notes;
      notes.hidden = false;
    } else {
      notes.textContent = "";
      notes.hidden = true;
    }

    var editBtn = li.querySelector(".edit-btn");
    editBtn.setAttribute("aria-label", "编辑待办：" + item.content);
    editBtn.addEventListener("click", function () {
      openDialog(item.id);
    });

    var deleteBtn = li.querySelector(".delete-btn");
    deleteBtn.setAttribute("aria-label", "删除待办：" + item.content);
    deleteBtn.addEventListener("click", function () {
      handleDelete(item.id);
    });

    return fragment;
  }

  function render() {
    var counts = Core.getCounts(data);
    var activeItems = data.items.filter(function (item) {
      return !item.completed;
    });
    var completedItems = data.items.filter(function (item) {
      return item.completed;
    });

    els.activeCount.textContent = String(counts.active);
    els.completedCount.textContent = "已完成 " + counts.completed + " 项";

    if (counts.total === 0) {
      els.todaySummary.textContent = "从一件小事开始，慢慢来";
    } else if (counts.active === 0) {
      els.todaySummary.textContent = "今天的待办全部完成啦";
    } else {
      els.todaySummary.textContent = "还有 " + counts.active + " 件待完成";
    }

    els.activeList.replaceChildren.apply(
      els.activeList,
      activeItems.map(createTodoElement)
    );
    els.activeList.hidden = activeItems.length === 0;

    if (activeItems.length === 0) {
      els.emptyState.hidden = false;
      if (counts.total === 0) {
        emptyTitle.textContent = "今天还没有待办";
        emptyDesc.textContent = "在上方写下第一件要做的事，它会出现在这里。";
      } else {
        emptyTitle.textContent = "今天的待办都完成啦";
        emptyDesc.textContent = showCompleted
          ? "完成的事项列在下方，随时可以恢复为未完成。"
          : "打开下方「显示已完成」可以回看已完成事项。";
      }
    } else {
      els.emptyState.hidden = true;
    }

    els.completedToggle.checked = showCompleted;
    els.completedSection.hidden = !showCompleted;
    els.completedList.replaceChildren.apply(
      els.completedList,
      completedItems.map(createTodoElement)
    );
    els.completedEmpty.hidden = completedItems.length !== 0;
  }

  /* ---------- 完成 / 删除 ---------- */

  function handleToggle(id, completed) {
    ensureToday();
    var nextState = Core.toggleTodo(data, id, completed, new Date());
    if (nextState === data) {
      render();
      return;
    }
    data = nextState;
    persist();
    render();
  }

  function handleDelete(id) {
    ensureToday();
    var item = data.items.find(function (entry) {
      return entry.id === id;
    });
    if (!item) {
      return;
    }
    var preview = item.content.length > 28 ? item.content.slice(0, 28) + "…" : item.content;
    if (!window.confirm("确定删除「" + preview + "」吗？")) {
      return;
    }
    data = Core.deleteTodo(data, id);
    persist();
    render();
  }

  /* ---------- 新增 / 编辑弹窗 ---------- */

  function hideFormError() {
    els.formError.textContent = "";
    els.formError.hidden = true;
    els.contentInput.classList.remove("has-error");
    els.contentInput.removeAttribute("aria-invalid");
  }

  function showFormError(message) {
    els.formError.textContent = message;
    els.formError.hidden = false;
    els.contentInput.classList.add("has-error");
    els.contentInput.setAttribute("aria-invalid", "true");
  }

  function updateDueStatus() {
    var value = els.dueInput.value;
    var hasValue = /^\d{2}:\d{2}/.test(value);
    els.dueStatus.textContent = hasValue ? "已填写 " + value.slice(0, 5) : "未填写";
    els.dueStatus.classList.toggle("is-filled", hasValue);
  }

  function updatePriorityStatus() {
    var label = Core.PRIORITY_LABELS[els.priorityInput.value];
    els.priorityStatus.textContent = label ? "已选择：" + label : "未填写";
    els.priorityStatus.classList.toggle("is-filled", Boolean(label));
  }

  function lockPageScroll(locked) {
    document.body.style.overflow = locked ? "hidden" : "";
  }

  function openDialog(id, presetContent) {
    ensureToday();
    editingId = id || null;

    var item = null;
    if (editingId) {
      item = data.items.find(function (entry) {
        return entry.id === editingId;
      });
      if (!item) {
        editingId = null;
        return;
      }
    }

    var preset = typeof presetContent === "string" ? presetContent : "";
    clearQuickAfterSave = !item && Boolean(preset.trim());

    els.dialogTitle.textContent = item ? "编辑待办" : "添加待办";
    els.dialogKicker.textContent = item ? "修改事项" : "新增事项";
    els.saveTodoBtn.textContent = item ? "保存修改" : "保存待办";

    els.contentInput.value = item ? item.content : preset;
    els.dueInput.value = item && item.dueTime ? item.dueTime : "";
    els.priorityInput.value = item && item.priority ? item.priority : "";
    els.notesInput.value = item ? item.notes : "";

    hideFormError();
    updateDueStatus();
    updatePriorityStatus();

    lockPageScroll(true);
    if (typeof els.dialog.showModal === "function") {
      els.dialog.showModal();
    } else {
      els.dialog.setAttribute("open", "");
    }
    els.contentInput.focus();
  }

  function closeDialog() {
    if (els.dialog.open && typeof els.dialog.close === "function") {
      els.dialog.close();
    } else {
      els.dialog.removeAttribute("open");
      handleDialogClosed();
    }
  }

  function handleDialogClosed() {
    editingId = null;
    clearQuickAfterSave = false;
    hideFormError();
    lockPageScroll(false);
  }

  function handleFormSubmit(event) {
    event.preventDefault();
    ensureToday();

    var input = {
      content: els.contentInput.value,
      dueTime: els.dueInput.value,
      priority: els.priorityInput.value,
      notes: els.notesInput.value,
    };

    if (!input.content.trim()) {
      showFormError("请填写事项内容。");
      els.contentInput.focus();
      return;
    }

    hideFormError();
    try {
      if (editingId) {
        data = Core.updateTodo(data, editingId, input, new Date());
      } else {
        data = Core.addTodo(data, input, new Date());
        if (clearQuickAfterSave) {
          els.quickAddInput.value = "";
          clearQuickError();
        }
      }
    } catch (error) {
      showFormError(error.message || "保存失败，请重试。");
      return;
    }

    persist();
    render();
    closeDialog();
  }

  function handleDialogBackdropClick(event) {
    if (event.target !== els.dialog) {
      return;
    }
    var rect = els.dialog.getBoundingClientRect();
    var inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) {
      closeDialog();
    }
  }

  /* ---------- 日期切换 ---------- */

  function ensureToday() {
    updateDateHeader();
    var todayKey = Core.getDateKey(new Date());
    if (data.date === todayKey) {
      return false;
    }
    if (els.dialog.open) {
      closeDialog();
    }
    data = Core.createEmptyState(todayKey);
    persist();
    showCompleted = false;
    render();
    return true;
  }

  /* ---------- 事件绑定与启动 ---------- */

  els.quickAddForm.addEventListener("submit", handleQuickAdd);
  els.quickAddInput.addEventListener("input", clearQuickError);
  els.openDetailAdd.addEventListener("click", function () {
    openDialog(null, els.quickAddInput.value);
  });

  els.completedToggle.addEventListener("change", function () {
    ensureToday();
    showCompleted = els.completedToggle.checked;
    render();
  });

  els.form.addEventListener("submit", handleFormSubmit);
  els.contentInput.addEventListener("input", hideFormError);
  els.dueInput.addEventListener("input", updateDueStatus);
  els.dueInput.addEventListener("change", updateDueStatus);
  els.priorityInput.addEventListener("change", updatePriorityStatus);
  els.priorityInput.addEventListener("input", updatePriorityStatus);

  els.clearDueBtn.addEventListener("click", function () {
    els.dueInput.value = "";
    updateDueStatus();
    els.dueInput.focus();
  });
  els.clearPriorityBtn.addEventListener("click", function () {
    els.priorityInput.value = "";
    updatePriorityStatus();
    els.priorityInput.focus();
  });

  els.closeDialogBtn.addEventListener("click", closeDialog);
  els.cancelDialogBtn.addEventListener("click", closeDialog);
  els.dialog.addEventListener("close", handleDialogClosed);
  els.dialog.addEventListener("click", handleDialogBackdropClick);

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      updateDateHeader();
      ensureToday();
    }
  });

  window.setInterval(function () {
    updateDateHeader();
    ensureToday();
  }, 60000);

  updateDateHeader();
  data = Core.loadState(getStorage(), Core.getDateKey(new Date()), new Date());
  render();
})();
