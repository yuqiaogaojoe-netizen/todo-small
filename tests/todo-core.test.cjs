"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Core = require("../todo-core.js");

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    dump() {
      return Object.fromEntries(store);
    },
  };
}

const DAY = "2026-12-29";
const FIXED_TIME = new Date(2026, 11, 29, 9, 30, 0);

test("本地日期键与日期标题按本地时区生成", () => {
  assert.equal(Core.getDateKey(FIXED_TIME), DAY);
  assert.equal(Core.getDateTitle(FIXED_TIME), "2026年12月29日 星期二");
});

test("快捷新增只填内容时，可选字段保存为未填写状态", () => {
  const state = Core.addTodo(Core.createEmptyState(DAY), { content: "  整理周报  " }, FIXED_TIME);
  assert.equal(state.items.length, 1);
  const item = state.items[0];
  assert.equal(item.content, "整理周报");
  assert.equal(item.dueTime, null);
  assert.equal(item.priority, null);
  assert.equal(item.notes, "");
  assert.equal(item.completed, false);
  assert.equal(item.completedAt, null);
  assert.ok(item.id);
  assert.equal(item.createdAt, FIXED_TIME.toISOString());
});

test("新待办插入到列表最前面，且内容不能为空", () => {
  let state = Core.createEmptyState(DAY);
  state = Core.addTodo(state, { content: "第一件事" }, FIXED_TIME);
  state = Core.addTodo(state, { content: "第二件事" }, FIXED_TIME);
  assert.deepEqual(state.items.map((item) => item.content), ["第二件事", "第一件事"]);
  assert.throws(() => Core.addTodo(state, { content: "   " }, FIXED_TIME), /待办内容不能为空/);
});

test("编辑时可以完整填写可选字段", () => {
  let state = Core.addTodo(Core.createEmptyState(DAY), { content: "准备会议" }, FIXED_TIME);
  const id = state.items[0].id;
  state = Core.updateTodo(
    state,
    id,
    {
      content: "准备周会资料",
      dueTime: "14:30",
      priority: "high",
      notes: "带上上周的数据\n提前打印两份",
    },
    FIXED_TIME
  );
  const item = state.items[0];
  assert.equal(item.content, "准备周会资料");
  assert.equal(item.dueTime, "14:30");
  assert.equal(item.priority, "high");
  assert.equal(item.notes, "带上上周的数据\n提前打印两份");
  assert.equal(item.completed, false);
});

test("编辑时可以清空截止时间与重要程度，恢复为未填写", () => {
  let state = Core.addTodo(
    Core.createEmptyState(DAY),
    {
      content: "提交报销",
      dueTime: "18:00",
      priority: "medium",
      notes: "贴在报销系统",
    },
    FIXED_TIME
  );
  const id = state.items[0].id;
  state = Core.updateTodo(
    state,
    id,
    {
      content: "提交报销",
      dueTime: "",
      priority: "",
      notes: "",
    },
    new Date(2026, 11, 29, 10, 0, 0)
  );
  const item = state.items[0];
  assert.equal(item.dueTime, null);
  assert.equal(item.priority, null);
  assert.equal(item.notes, "");
  assert.equal(item.id, id);
  assert.equal(item.updatedAt, new Date(2026, 11, 29, 10, 0, 0).toISOString());
});

test("可选字段的非法值会被安全清理", () => {
  const clean = Core.sanitizeTodoInput({
    content: "测试",
    dueTime: "25:99",
    priority: "urgent",
    notes: "  备注  ",
  });
  assert.deepEqual(clean, {
    content: "测试",
    dueTime: null,
    priority: null,
    notes: "备注",
  });
  assert.equal(Core.sanitizeTodoInput({ content: "测试", dueTime: "08:05:30" }).dueTime, "08:05");
});

test("编辑不存在的待办不会改动原状态", () => {
  const state = Core.addTodo(Core.createEmptyState(DAY), { content: "原有事项" }, FIXED_TIME);
  const next = Core.updateTodo(state, "not-exist", { content: "新内容" }, FIXED_TIME);
  assert.equal(next, state);
});

test("标记完成后默认计入已完成，可恢复为未完成", () => {
  let state = Core.addTodo(Core.createEmptyState(DAY), { content: "买咖啡" }, FIXED_TIME);
  const id = state.items[0].id;

  state = Core.toggleTodo(state, id, true, new Date(2026, 11, 29, 11, 0, 0));
  assert.equal(state.items[0].completed, true);
  assert.equal(state.items[0].completedAt, new Date(2026, 11, 29, 11, 0, 0).toISOString());
  assert.deepEqual(Core.getCounts(state), { total: 1, active: 0, completed: 1 });

  state = Core.toggleTodo(state, id, false, new Date(2026, 11, 29, 11, 5, 0));
  assert.equal(state.items[0].completed, false);
  assert.equal(state.items[0].completedAt, null);
  assert.deepEqual(Core.getCounts(state), { total: 1, active: 1, completed: 0 });
});

test("删除待办后数量和列表同步", () => {
  let state = Core.createEmptyState(DAY);
  state = Core.addTodo(state, { content: "事项一" }, FIXED_TIME);
  state = Core.addTodo(state, { content: "事项二" }, FIXED_TIME);
  const id = state.items[1].id;
  state = Core.deleteTodo(state, id);
  assert.deepEqual(state.items.map((item) => item.content), ["事项二"]);
  const unchanged = Core.deleteTodo(state, "not-exist");
  assert.equal(unchanged, state);
});

test("localStorage 读写往返后数据保持完整", () => {
  let state = Core.addTodo(
    Core.createEmptyState(DAY),
    {
      content: "写周报",
      dueTime: "16:00",
      priority: "low",
      notes: "本周重点",
    },
    FIXED_TIME
  );
  state = Core.toggleTodo(state, state.items[0].id, true, FIXED_TIME);
  const storage = memoryStorage();

  assert.equal(Core.saveState(storage, state), true);
  const loaded = Core.loadState(storage, DAY, FIXED_TIME);
  assert.deepEqual(loaded, state);
});

test("跨天、无数据或损坏的数据只会得到当天的新清单", () => {
  const storage = memoryStorage({
    [Core.STORAGE_KEY]: JSON.stringify({
      date: "2026-12-28",
      items: [{ id: "old", content: "昨天的事" }],
    }),
  });
  assert.deepEqual(Core.loadState(storage, DAY, FIXED_TIME), Core.createEmptyState(DAY));

  assert.deepEqual(
    Core.loadState(memoryStorage({ [Core.STORAGE_KEY]: "{broken" }), DAY, FIXED_TIME),
    Core.createEmptyState(DAY)
  );
  assert.deepEqual(
    Core.loadState(memoryStorage({ [Core.STORAGE_KEY]: '{"date":"2026-12-29","items":"oops"}' }), DAY, FIXED_TIME),
    Core.createEmptyState(DAY)
  );
  assert.deepEqual(Core.loadState(null, DAY, FIXED_TIME), Core.createEmptyState(DAY));
});

test("读取存储时清理非法条目并补齐缺失的可选字段", () => {
  const storage = memoryStorage({
    [Core.STORAGE_KEY]: JSON.stringify({
      date: DAY,
      items: [
        null,
        { id: "valid", content: "  保留我  ", dueTime: "bad", priority: "high" },
        { id: "blank", content: "   " },
      ],
    }),
  });
  const loaded = Core.loadState(storage, DAY, FIXED_TIME);
  assert.equal(loaded.items.length, 1);
  assert.equal(loaded.items[0].id, "valid");
  assert.equal(loaded.items[0].content, "保留我");
  assert.equal(loaded.items[0].dueTime, null);
  assert.equal(loaded.items[0].priority, "high");
  assert.equal(loaded.items[0].notes, "");
  assert.equal(loaded.items[0].completed, false);
});

test("存储写入失败时返回 false 而不是抛出异常", () => {
  const brokenStorage = {
    setItem() {
      throw new Error("QuotaExceededError");
    },
  };
  const state = Core.createEmptyState(DAY);
  assert.equal(Core.saveState(brokenStorage, state), false);
  assert.equal(Core.saveState(null, state), false);
});
