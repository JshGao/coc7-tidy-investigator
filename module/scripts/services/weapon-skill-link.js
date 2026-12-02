import { MODULE_ID, SKILL_CATEGORIES } from "../constants.js";
import { findSkillByName, splitSkillName } from "../compat.js";

/**
 * 武器技能自动关联。
 *
 * CoC7 武器条目里的 `system.skill.main/alternativ` 通常只带一个 CoC-ID（如
 * `i.skill.firearms-handgun`）或本地化技能名，不带角色身上的技能 id。把武器
 * 拖进角色后，武器可以靠名字找到已有技能，但角色没有该技能时武器行动会失败。
 *
 * 这里在武器创建后：
 * 1. 用 id / 名字 / CoC-ID 找角色已有技能，找到就写回 `system.skill.*.id`；
 * 2. 找不到时从 CoC7 技能包补齐；
 * 3. 空白武器（刚点「新增武器」）按名称 / 近战远程属性推断一个默认技能。
 */

/** 同一把武器可能被 createItem 钩子与手动调用同时处理，合并成一次。 */
const inFlight = new Map();

/** 同一角色上的多次武器创建串行处理，避免并发补齐出重复技能。 */
const actorQueues = new Map();

const SKILL_COCID_RE = /^i\.skill\.[a-z0-9-]+$/i;
const SKILL_COCID_PREFIX = "CoC7.CoCIDFlag.keys.";
const SKILL_KEYS = ["main", "alternativ"];

/** 全部标准技能 CoC-ID，用于「本地化名字 → CoC-ID」反查。 */
const STANDARD_SKILL_COCIDS = SKILL_CATEGORIES.flatMap((category) =>
  category.cocids.map((id) => `i.skill.${id}`),
);

/** 远程武器名称关键词 → CoC-ID（顺序敏感：先匹配更具体的）。 */
const RANGED_KEYWORDS = [
  [/shotgun|scattergun|霰弹|散弹|猎枪/i, "i.skill.firearms-rifle-shotgun"],
  [/rifle|carbine|步枪|来复|卡宾|猎象/i, "i.skill.firearms-rifle-shotgun"],
  [/sub-?machine|smg|冲锋枪|汤普森|thompson|\bmp\d/i, "i.skill.firearms-submachine-gun"],
  [/machine\s*gun|机枪|重机枪|轻机枪/i, "i.skill.firearms-machine-gun"],
  [/crossbow|bow|弩|弓|箭/i, "i.skill.firearms-bow"],
  [/flamethrower|喷火|火焰喷射/i, "i.skill.firearms-flamethrower"],
  [/artillery|cannon|howitzer|火炮|炮/i, "i.skill.firearms-artillery"],
  [/rocket|missile|launcher|火箭|重武器|heavy weapon/i, "i.skill.firearms-heavy-weapons"],
  [/pistol|revolver|handgun|手枪|左轮/i, "i.skill.firearms-handgun"],
];

/** 近战武器名称关键词 → CoC-ID；没命中时默认格斗（斗殴）。 */
const MELEE_KEYWORDS = [
  [/chainsaw|链锯|电锯/i, "i.skill.fighting-chainsaw"],
  [/axe|hatchet|斧/i, "i.skill.fighting-axe"],
  [/spear|lance|pike|矛|骑枪|长枪/i, "i.skill.fighting-spear"],
  [/whip|鞭/i, "i.skill.fighting-whip"],
  [/flail|nunchaku|连枷|双节棍/i, "i.skill.fighting-flail"],
  [/garrote|绞索|钢丝/i, "i.skill.fighting-garrote"],
  [/sword|sabre|saber|scimitar|剑|军刀|弯刀|马刀/i, "i.skill.fighting-sword"],
];

function normalize(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function isSkillCocid(value) {
  return SKILL_COCID_RE.test(String(value ?? "").trim());
}

/** 从 i18n 存储中按扁平或嵌套路径取字符串。 */
function translationValue(store, key) {
  if (!store) return "";
  const direct = store[key];
  if (typeof direct === "string") return direct;
  const nested = globalThis.foundry?.utils?.getProperty?.(store, key);
  return typeof nested === "string" ? nested : "";
}

/** CoC-ID → 当前语言下的技能名；普通名字原样返回。 */
export function localizedSkillName(name) {
  const raw = String(name ?? "").trim();
  if (!raw) return "";
  if (!isSkillCocid(raw)) return raw;
  const label = globalThis.game?.i18n?.localize?.(`${SKILL_COCID_PREFIX}${raw}`);
  return label && label !== `${SKILL_COCID_PREFIX}${raw}` ? label : raw;
}

/**
 * 本地化技能名 → CoC-ID（例如「射击（手枪）」→ i.skill.firearms-handgun）。
 * 同时检查当前语言与英文回退名；找不到时返回空串。
 */
export function skillCocidFromName(name) {
  const raw = String(name ?? "").trim();
  if (!raw) return "";
  if (isSkillCocid(raw)) return raw;

  const i18n = globalThis.game?.i18n;
  const stores = [i18n?._fallback, i18n?.translations].filter(Boolean);
  const target = normalize(raw);

  for (const cocid of STANDARD_SKILL_COCIDS) {
    if (cocid.endsWith("-any")) continue;
    for (const store of stores) {
      if (normalize(translationValue(store, `${SKILL_COCID_PREFIX}${cocid}`)) === target) return cocid;
    }
    // 当前语言缺失该键时 localize 会回退到英文；上面的 _fallback 已覆盖。
    const label = i18n?.localize?.(`${SKILL_COCID_PREFIX}${cocid}`);
    if (label && label !== `${SKILL_COCID_PREFIX}${cocid}` && normalize(label) === target) return cocid;
  }
  return "";
}

/**
 * 根据武器名与属性推断关联技能。
 * 空武器 / 名字无法识别时：远程默认手枪，近战默认斗殴。
 */
export function inferWeaponSkillCocid(weapon) {
  const system = weapon?.system ?? weapon ?? {};
  const properties = system.properties ?? {};
  const name = String(weapon?.name ?? "").trim();

  if (properties.thrown) return "i.skill.throw";

  const table = properties.rngd ? RANGED_KEYWORDS : MELEE_KEYWORDS;
  for (const [pattern, cocid] of table) {
    if (pattern.test(name)) return cocid;
  }

  if (properties.rngd) {
    if (properties.shotgun) return "i.skill.firearms-rifle-shotgun";
    if (properties.auto || properties.brst) return "i.skill.firearms-submachine-gun";
    return "i.skill.firearms-handgun";
  }
  return "i.skill.fighting-brawl";
}

/** CoC7 战斗技能属性：按 CoCID 前缀补，避免中文全角名字导致 firearm/fighting 缺失。 */
function skillPropertiesForCocid(cocid, current = {}) {
  const properties = { ...(current ?? {}) };
  if (!cocid) return properties;
  if (cocid.startsWith("i.skill.fighting-")) {
    properties.fighting = true;
    properties.firearm = false;
    properties.ranged = false;
    properties.special = true;
  } else if (cocid.startsWith("i.skill.firearms-")) {
    properties.firearm = true;
    properties.fighting = false;
    properties.ranged = false;
    properties.special = true;
  }
  return properties;
}

function sameProperties(a, b) {
  const left = a ?? {};
  const right = b ?? {};
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (left[key] !== right[key]) return false;
  }
  return true;
}

/**
 * 修正武器关联技能的 item 配置。
 *
 * CoC7 的 `guessNameParts` 只解析 ASCII 括号；中文 CoCID 标签「射击（手枪）」如果直接
 * 当成 item 名，`getItemOrAdd` / 技能检定会找不到技能。这里统一成「射击 (手枪)」，
 * 并按 CoCID 补齐 firearm / fighting / special 属性。
 *
 * @returns {null | {_id: string, name?: string, "system.skillName"?: string, "system.specialization"?: string, "system.properties"?: object}}
 */
export function normalizeWeaponSkillItem(item) {
  if (!item || item.type !== "skill") return null;
  const cocid = String(item.flags?.CoC7?.cocidFlag?.id ?? "").trim();
  if (!isSkillCocid(cocid)) return null;

  const updates = {};
  const currentName = String(item.name ?? "").trim();
  const parsed = splitSkillName(currentName);

  if (parsed.specialization) {
    const canonical = `${parsed.specialization} (${parsed.skillName})`;
    if (canonical !== currentName) updates.name = canonical;
    if (item.system?.skillName !== parsed.skillName) updates["system.skillName"] = parsed.skillName;
    if (item.system?.specialization !== parsed.specialization) {
      updates["system.specialization"] = parsed.specialization;
    }
  }

  const properties = skillPropertiesForCocid(cocid, item.system?.properties);
  if (parsed.specialization) properties.special = true;
  if (!sameProperties(item.system?.properties, properties)) {
    updates["system.properties"] = properties;
  }

  if (!Object.keys(updates).length) return null;
  updates._id = item.id;
  return updates;
}

/** 武器当前携带的技能引用（只要 name 非空）。 */
function weaponSkillRefs(weapon) {
  const refs = [];
  for (const key of SKILL_KEYS) {
    const ref = weapon?.system?.skill?.[key];
    const name = String(ref?.name ?? "").trim();
    if (name) refs.push({ key, name });
  }
  return refs;
}

function skillIds(actor) {
  return new Set(
    [...(actor?.items ?? [])]
      .filter((item) => item.type === "skill")
      .map((item) => item.id),
  );
}

/**
 * 在角色身上补一个技能。
 * 优先走系统 `getItemOrAdd`（会从世界 / CoC7 技能包按 CoC-ID 或名字查找并创建）；
 * 7.24 返回数组、8.16 返回单个文档，这里统一。系统中找不到的普通名字建一个空白
 * 技能兜底；CoC-ID 找不到则返回 null（空技能没有意义）。
 */
async function addSkill(actor, name) {
  const raw = String(name ?? "").trim();
  if (!raw) return null;

  const cocid = skillCocidFromName(raw);
  const lookup = cocid || raw;
  let item = null;

  if (typeof actor.getItemOrAdd === "function") {
    try {
      const result = await actor.getItemOrAdd(lookup, "skill");
      item = Array.isArray(result) ? result[0] : result;
    } catch (error) {
      console.warn(`${MODULE_ID} | 自动补齐武器技能失败：${lookup}`, error);
    }
  }
  if (item && item.type !== "skill") item = null;

  if (!item && !cocid && !isSkillCocid(raw)) {
    const parts = splitSkillName(raw);
    try {
      const [created] = await actor.createEmbeddedDocuments("Item", [{
        name: raw,
        type: "skill",
        system: {
          skillName: parts.skillName,
          specialization: parts.specialization,
          properties: { special: Boolean(parts.specialization) },
          flags: { developement: false },
        },
      }]);
      item = created ?? null;
    } catch (error) {
      console.warn(`${MODULE_ID} | 创建空白武器技能失败：${raw}`, error);
    }
  }

  return item?.type === "skill" ? item : null;
}

/** 把从技能包克隆出来的英文技能名改成当前语言，并规范成 CoC7 可解析的 ASCII 括号格式。 */
async function localizeCreatedSkill(item, refName, cocid) {
  const label = localizedSkillName(cocid || refName);
  if (!item || !label) return;
  const parts = splitSkillName(label);
  const name = parts.specialization ? `${parts.specialization} (${parts.skillName})` : parts.skillName;
  const updates = {};
  if (item.name !== name) updates.name = name;
  if (item.system?.skillName !== parts.skillName) updates["system.skillName"] = parts.skillName;
  if (item.system?.specialization !== parts.specialization) {
    updates["system.specialization"] = parts.specialization;
  }
  const properties = skillPropertiesForCocid(cocid || skillCocidFromName(refName), item.system?.properties);
  if (parts.specialization) properties.special = true;
  if (!sameProperties(item.system?.properties, properties)) {
    updates["system.properties"] = properties;
  }
  if (!Object.keys(updates).length) return;
  try {
    await item.update(updates);
  } catch (error) {
    console.warn(`${MODULE_ID} | 本地化自动补齐的技能失败：${label}`, error);
  }
}

function joinNames(names) {
  const separator = String(globalThis.game?.i18n?.lang ?? "").toLowerCase().startsWith("zh") ? "、" : ", ";
  return names.join(separator);
}

function notifyLinked(weapon, result) {
  const notifications = globalThis.ui?.notifications;
  const i18n = globalThis.game?.i18n;
  if (!notifications || !i18n) return;

  if (result.created.length) {
    const key = result.inferred ? "C7TIDY.Weapon.AutoSkillDefaultCreated" : "C7TIDY.Weapon.AutoSkillCreated";
    notifications.info(i18n.format(key, {
      weapon: weapon.name,
      skills: joinNames(result.created.map((skill) => skill.name)),
    }));
  } else if (result.linked.length) {
    const key = result.inferred ? "C7TIDY.Weapon.AutoSkillDefaultLinked" : "C7TIDY.Weapon.AutoSkillLinked";
    notifications.info(i18n.format(key, {
      weapon: weapon.name,
      skills: joinNames(result.linked.map((entry) => entry.skill.name)),
    }));
  }

  if (!result.createMissing) return;
  for (const entry of result.missing) {
    notifications.warn(i18n.format("C7TIDY.Weapon.AutoSkillMissing", {
      weapon: weapon.name,
      skill: localizedSkillName(entry.name) || entry.name,
    }));
  }
}

async function runLink(actor, weapon, { createMissing = true } = {}) {
  if (!actor || !weapon || weapon.type !== "weapon") return null;
  if (!["character", "npc", "creature"].includes(actor.type)) return null;
  if (weapon.parent?.id && weapon.parent.id !== actor.id) return null;

  const refs = weaponSkillRefs(weapon);
  const inferred = refs.length === 0;
  if (inferred) refs.push({ key: "main", name: inferWeaponSkillCocid(weapon) });

  const existing = skillIds(actor);
  const updates = {};
  const linked = [];
  const created = [];
  const createdIds = new Set();
  const missing = [];

  for (const ref of refs) {
    const currentId = String(weapon.system?.skill?.[ref.key]?.id ?? "").trim();
    const current = currentId ? actor.items.get(currentId) : null;
    if (current?.type === "skill") {
      // 修复历史数据：中文全角括号 / 缺失的 firearm 等属性会让技能检定找不到技能。
      const normalized = normalizeWeaponSkillItem(current);
      if (normalized) {
        const { _id, ...skillUpdates } = normalized;
        try {
          await current.update(skillUpdates);
        } catch (error) {
          console.warn(`${MODULE_ID} | 规范化武器技能失败：${current.name}`, error);
        }
      }
      // 7.24 的系统逻辑只写 id、不写 name；顺手把 CoCID 名字统一成角色身上的技能名。
      if (String(weapon.system?.skill?.[ref.key]?.name ?? "") !== current.name) {
        updates[`system.skill.${ref.key}.name`] = current.name;
      }
      continue;
    }

    let skill = findSkillByName(actor, ref.name);
    if (!skill && createMissing) {
      skill = await addSkill(actor, ref.name);
      if (skill && !existing.has(skill.id) && !createdIds.has(skill.id)) {
        createdIds.add(skill.id);
        await localizeCreatedSkill(skill, ref.name, skillCocidFromName(ref.name));
      }
    }

    if (!skill || skill.type !== "skill") {
      missing.push(ref);
      continue;
    }

    if (!existing.has(skill.id) && !createdIds.has(skill.id)) {
      createdIds.add(skill.id);
      created.push(skill);
    }
    updates[`system.skill.${ref.key}.id`] = skill.id;
    updates[`system.skill.${ref.key}.name`] = skill.name;
    linked.push({ ...ref, skill });
  }

  if (Object.keys(updates).length) {
    await weapon.update(updates);
  }

  const result = { linked, created, missing, inferred, createMissing };
  if (linked.length || (createMissing && missing.length)) notifyLinked(weapon, result);
  return result;
}

/**
 * 为武器补齐 / 关联技能。并发调用会复用同一个 Promise。
 *
 * @param {Actor} actor
 * @param {Item} weapon
 * @param {{createMissing?: boolean}} [options]
 * @returns {Promise<null | {linked: object[], created: Item[], missing: object[], inferred: boolean, createMissing: boolean}>}
 */
export function ensureWeaponSkills(actor, weapon, { createMissing = true } = {}) {
  if (!actor || !weapon || weapon.type !== "weapon") return Promise.resolve(null);
  const key = weapon.uuid || `${actor.uuid ?? actor.id}:${weapon.id ?? weapon.name}`;
  const pending = inFlight.get(key);
  if (pending) return pending;

  const actorKey = actor.uuid ?? actor.id;
  const previous = actorQueues.get(actorKey) ?? Promise.resolve();
  const run = () => runLink(actor, weapon, { createMissing })
    .catch((error) => {
      console.warn(`${MODULE_ID} | 自动关联武器技能失败：${weapon.name}`, error);
      return null;
    });

  const task = previous.then(run, run).finally(() => {
    inFlight.delete(key);
    if (actorQueues.get(actorKey) === task) actorQueues.delete(actorKey);
  });

  inFlight.set(key, task);
  actorQueues.set(actorKey, task);
  return task;
}

/* -------------------------------------------- */
/* 历史数据迁移                                  */
/* -------------------------------------------- */

const WEAPON_SKILL_MIGRATION_VERSION = 1;

/**
 * 一次性修正已有角色的武器关联技能：
 * - 「射击（手枪）」→「射击 (手枪)」，让 getItemOrAdd / 技能检定可解析；
 * - 按 CoCID 补 firearm / fighting / special 属性；
 * - 同步武器上的 skill.main/alternativ.name。
 */
export async function migrateWeaponSkills() {
  const game = globalThis.game;
  if (!game?.user?.isGM || !game.actors || !game.settings) return false;

  let currentVersion = 0;
  try {
    currentVersion = Number(game.settings.get(MODULE_ID, "weaponSkillMigration")) || 0;
  } catch {
    return false;
  }
  if (currentVersion >= WEAPON_SKILL_MIGRATION_VERSION) return false;

  let updatedSkills = 0;
  let updatedWeapons = 0;
  const actors = [...game.actors].filter((actor) => ["character", "npc", "creature"].includes(actor.type));

  for (const actor of actors) {
    try {
      const skillUpdates = [];
      const renamed = new Map();
      for (const item of actor.items) {
        if (item.type !== "skill") continue;
        const update = normalizeWeaponSkillItem(item);
        if (!update) continue;
        if (update.name) renamed.set(item.id, update.name);
        skillUpdates.push(update);
      }
      if (skillUpdates.length) {
        await actor.updateEmbeddedDocuments("Item", skillUpdates);
        updatedSkills += skillUpdates.length;
      }

      if (!renamed.size) continue;
      const weaponUpdates = [];
      for (const weapon of actor.items.filter((item) => item.type === "weapon")) {
        const update = {};
        for (const key of SKILL_KEYS) {
          const ref = weapon.system?.skill?.[key];
          const nextName = ref?.id ? renamed.get(ref.id) : null;
          if (nextName && ref.name !== nextName) update[`system.skill.${key}.name`] = nextName;
        }
        if (Object.keys(update).length) weaponUpdates.push({ _id: weapon.id, ...update });
      }
      if (weaponUpdates.length) {
        await actor.updateEmbeddedDocuments("Item", weaponUpdates);
        updatedWeapons += weaponUpdates.length;
      }
    } catch (error) {
      console.warn(`${MODULE_ID} | 武器技能迁移失败：${actor.name}`, error);
    }
  }

  try {
    await game.settings.set(MODULE_ID, "weaponSkillMigration", WEAPON_SKILL_MIGRATION_VERSION);
  } catch (error) {
    console.warn(`${MODULE_ID} | 记录武器技能迁移版本失败`, error);
  }
  console.info(`${MODULE_ID} | 武器技能迁移完成`, { version: WEAPON_SKILL_MIGRATION_VERSION, skills: updatedSkills, weapons: updatedWeapons });
  return true;
}
