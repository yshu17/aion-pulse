-- The schema of data/pulse.db: one game database for every tab of Pulse+ (docs/ADR-002-pulse-db.md).
-- The builder (core/pulse_db/build.py) and the launcher's tests (launcher/src/core/db) both read this file.
-- Rules: the key is the client's id as text; links are ids only; NULL is «not known»; every row has a source;
-- derived values (the search key, flags) are made by the build, never by the program.

CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value NOT NULL                 -- text; «spec_dict» is a BLOB, the dictionary of item.spec
);

-- every NPC and monster any source knows; a marker of the map's own («poi:Имя») is an NPC of source «map»
CREATE TABLE npc (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,        -- lower case, «ё» as «е»: for search
  kind TEXT,                     -- «Монстр», «Торговец», «Стражник» …
  rank TEXT,                     -- «Обычный», «Элитный», «Героический», «Легендарный»
  level INTEGER,
  race TEXT,
  faction TEXT,
  role TEXT,                     -- merchant, teleport, warehouse … (the client's function)
  icon TEXT,                     -- a picture of data/bestiary/icons
  deco INTEGER NOT NULL DEFAULT 0,     -- decorative: no function, no quest (the map's small blue dots)
  sp_only INTEGER NOT NULL DEFAULT 0,  -- known only by the client's spawn groups: may appear on a condition
  source TEXT NOT NULL,          -- bestiary | client | map | own
  -- the bestiary's card (stage 2): who is listed in the «NPC / Бестиарий» tab and what its card shows
  listed INTEGER NOT NULL DEFAULT 0,   -- a record of the bestiary (the tab lists these)
  category TEXT,                 -- monster | npc
  internal_name TEXT,
  title TEXT,                    -- «Торговая компания …»
  description TEXT,              -- the service, «Продаёт предметы.»
  search_text TEXT NOT NULL DEFAULT '',  -- every name and the id, lower case: the tab's search
  sort_key TEXT NOT NULL DEFAULT '',     -- the Russian order of the name (lower case, «ё» as «е»)
  zone_names TEXT NOT NULL DEFAULT '',
  hp_bar INTEGER,                -- the HP artwork's rank 1…4
  has_profile INTEGER NOT NULL DEFAULT 0,
  service INTEGER NOT NULL DEFAULT 0,  -- technical and duplicate records: a group of their own
  point_count INTEGER NOT NULL DEFAULT 0,  -- the NPC's points in npc_point (its aliases' too): the same count the map shows
  drop_count INTEGER NOT NULL DEFAULT 0,
  drops BLOB,                    -- the item ids it drops (the knowledge base's list) in the card's order, packed (see below)
  profile TEXT,                  -- the rest of the card as JSON: stats, kb_locations, kb_url, kb_status, trade_tabs …
  world_drops BLOB               -- Legacy: the shared «Мировой дроп» list of legacy.aiondb.ru, packed as drops
);
CREATE INDEX npc_name_key ON npc (name_key);
CREATE INDEX npc_listed ON npc (listed, service);

-- another id the same NPC goes by: a marker of the map («poi:Имя») is the NPC of that name
CREATE TABLE npc_alias (
  alias TEXT NOT NULL,
  npc_id TEXT NOT NULL,
  PRIMARY KEY (alias, npc_id)
);
CREATE INDEX npc_alias_npc ON npc_alias (npc_id);

-- every point of every NPC: the map's (spawns.json), the game data's (npc_points), the bestiary's own; one place once
CREATE TABLE npc_point (
  npc_id TEXT NOT NULL,
  map_id TEXT NOT NULL,
  x REAL NOT NULL,               -- game coordinates, as the map's toImage takes them
  y REAL NOT NULL,
  z REAL NOT NULL DEFAULT 0,
  source TEXT NOT NULL           -- map | client | bestiary | own (data/own_points.json) | collected (data/collected_points_legacy.tsv)
);
CREATE INDEX npc_point_npc ON npc_point (npc_id);
CREATE INDEX npc_point_map ON npc_point (map_id);

-- every item any source knows, once (stage 3): the names of chat links (item_names.tsv), the catalog of item cards
-- (watch_items.csv, its fields win), their descriptions (item_specs.json.gz) and the bestiary's drops
CREATE TABLE item (
  id INTEGER PRIMARY KEY,        -- the client's item id (a number: the drop links below stay small)
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  level INTEGER,
  category TEXT,                 -- the list's group: «Лата», «Оружие» … «Припасы», «Прочее»
  grade TEXT,                    -- junk | common | rare | legend | unique | epic | mythic
  kind TEXT,                     -- finer type for the filter: «Меч», «Кольца»
  icon TEXT,                     -- a picture of data/icons (without «.png»), the catalog's
  drop_icon TEXT,                -- a picture of data/bestiary/icons/items, the bestiary's
  catalog_ord INTEGER,           -- the place in the catalog (it has a card); NULL: only a name
  spec BLOB,                     -- the card's description, JSON {name, grade, blocks}, deflated with meta «spec_dict»
  dropped_by BLOB,               -- the NPC ids that drop it, sorted, packed as steps (see below)
  desc_key TEXT                  -- the card's description as plain search text (lower case, «ё» as «е»), the name not in it; NULL: no card
);
CREATE INDEX item_name_key ON item (name_key);
CREATE INDEX item_catalog ON item (catalog_ord) WHERE catalog_ord IS NOT NULL;

-- The drops are 2.5 million NPC → item links read on exactly two paths: an NPC's card (npc.drops) and the NPCs found by
-- a dropped item (item.dropped_by). They are kept as packed id lists there (~14 MB) rather than as a link table with its
-- index (~74 MB): 7 bits an id byte, low bits first, the high bit set while more bytes follow (core/pulse_db/build.py
-- pack_ids, launcher/src/core/db/packed.ts). The client's own drop tables come in stage 4.

-- what a merchant sells, in the card's order
CREATE TABLE npc_stock (
  npc_id TEXT NOT NULL,
  ord INTEGER NOT NULL,
  item_id TEXT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  rarity TEXT,
  level TEXT,
  icon TEXT,                     -- a picture of data/bestiary/icons («client/icon_item_….png»)
  grp TEXT,                      -- the trade tab's group, «Бакалея»
  trade_mode TEXT,               -- «Покупка», «Обмен» …
  PRIMARY KEY (npc_id, ord)
);

-- the zones and the named regions an NPC stands in, and its approximate spawn areas (the bestiary's)
CREATE TABLE npc_zone (npc_id TEXT NOT NULL, map_id TEXT NOT NULL, name TEXT NOT NULL);
CREATE INDEX npc_zone_npc ON npc_zone (npc_id);
CREATE TABLE npc_region (npc_id TEXT NOT NULL, map_id TEXT NOT NULL, name TEXT NOT NULL);
CREATE INDEX npc_region_npc ON npc_region (npc_id);
CREATE TABLE npc_area (
  npc_id TEXT NOT NULL, map_id TEXT NOT NULL, area_id TEXT NOT NULL, point_count INTEGER NOT NULL,
  center_x REAL, center_y REAL, names TEXT NOT NULL, polygon TEXT NOT NULL  -- JSON lists
);
CREATE INDEX npc_area_npc ON npc_area (npc_id);

-- stage 4: the game data's quests, recipes and vendors (core/game_data, data/game). The client's drop list is not a
-- table of its own: it is a part of the bestiary's (npc.drops / item.dropped_by hold every one of its 1.4 million links).

-- every quest: the game data's, and the names of chat links (quest_names.tsv) for the rest
CREATE TABLE quest (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  min_level INTEGER,
  max_level INTEGER,             -- 0: no upper limit
  race TEXT,                     -- «pc_light», «pc_dark» or both, comma-separated
  category TEXT,                 -- «quest | Элтнен»
  repeatable INTEGER,
  giver TEXT,                    -- the NPC that gives it (npc.id), NULL when not known
  ender TEXT,                    -- the NPC that takes it back
  rewards TEXT,                  -- JSON [{type, group, item, amount}]
  steps TEXT                     -- JSON: what to do, from the client's quest tables (core/pulse_db/quest_steps.py); NULL: none known
);
CREATE INDEX quest_giver ON quest (giver);
CREATE INDEX quest_ender ON quest (ender);
CREATE INDEX quest_name_key ON quest (name_key);

-- the crafting recipes and their parts, in the recipe's order
CREATE TABLE recipe (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  product INTEGER,               -- item.id of what it makes
  count INTEGER,                 -- how many it makes
  profession TEXT,               -- weaponsmith | armorsmith | tailoring | handiwork | alchemy | cooking | convert
  level INTEGER,
  race TEXT,
  combo TEXT                     -- JSON list of the item ids a critical success may make instead
);
CREATE INDEX recipe_product ON recipe (product);
CREATE TABLE recipe_part (
  recipe_id INTEGER NOT NULL,
  ord INTEGER NOT NULL,
  item_id INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (recipe_id, ord)
);
CREATE INDEX recipe_part_item ON recipe_part (item_id);

-- what an NPC trades by the client's lists (the bestiary's goods with groups and names are npc_stock)
CREATE TABLE vendor_item (
  npc_id TEXT NOT NULL,
  item_id INTEGER NOT NULL,
  kind TEXT NOT NULL             -- trade_info | abyss_trade_info | extra_currency_trade_info | trade_in_trade_info | coupon_trade_info
                                 -- | site_trade (a shop of legacy.aiondb.ru the client has no list of)
);
CREATE INDEX vendor_item_npc ON vendor_item (npc_id);
CREATE INDEX vendor_item_item ON vendor_item (item_id);

-- the client's own price and class levels of an item (an addition to schema 9, a database may lack it; core/pulse_db/prices.py): one base price, the Abyss / coin costs,
-- and for each class the character level it may use the item from (0: it may not)
CREATE TABLE item_price (
  item_id INTEGER PRIMARY KEY,
  price INTEGER NOT NULL,          -- kinah; the merchant buys back at half
  unit INTEGER NOT NULL,           -- the pack size the price is for (0: one)
  abyss_point INTEGER NOT NULL,    -- Abyss points
  abyss_item INTEGER,              -- item id of the medal paid with the points (NULL: none)
  abyss_count INTEGER NOT NULL,
  extra_item INTEGER,              -- item id of the coin paid instead of kinah (NULL: none)
  extra_count INTEGER NOT NULL,
  quality INTEGER NOT NULL,        -- 0 common … 5 mythic
  classes TEXT NOT NULL,           -- eight levels joined by commas: fighter, knight, assassin, ranger, wizard, elementalist, chanter, cleric
  book INTEGER NOT NULL,           -- 1: a skill book
  pvp INTEGER NOT NULL DEFAULT 0,  -- 1: the item's own bonus lines add PvP attack or defence (the database's «Особые: PvP»)
  expire INTEGER NOT NULL DEFAULT 0 -- minutes the item lasts (client expire_time), 0: forever («Особые: Временные»)
);

-- the goods a merchant sells at a price rate of its own, in thousandths: 60000 is 60 times item_price.price
-- (an addition to schema 9, a database may lack it)
CREATE TABLE npc_price_rate (
  npc_id TEXT NOT NULL,
  item_id INTEGER NOT NULL,
  rate INTEGER NOT NULL,
  PRIMARY KEY (npc_id, item_id)
);

-- the divine power a morph («Обработка») takes: client_combine_recipe require_dp, only the recipes that take some
-- (an addition to schema 9, a database may lack it)
CREATE TABLE recipe_dp (
  recipe_id INTEGER PRIMARY KEY,
  dp INTEGER NOT NULL
);

-- stage 5 (map:45): the client's catalog export (client_extract/fresh_catalog/catalog.sqlite, core/pulse_db/catalog.py)

-- the titles of the client (client_titles)
CREATE TABLE title (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  description TEXT,
  race TEXT,                     -- «pc_light», «pc_dark» or both, comma-separated (title_race 0 / 1 / 2)
  stats TEXT,                    -- JSON {bonus: ["maxHp 20", …], priority, type, location: the client's string key}
  icon TEXT                      -- a picture of data/icons: the card item that gives the title, the generic title card else
);
CREATE INDEX title_name_key ON title (name_key);

-- every skill of the client: the skill books and the stigmas point here
CREATE TABLE skill (
  id INTEGER PRIMARY KEY,
  internal_name TEXT NOT NULL,   -- the client's name the books and stigmas use (case is not the same everywhere)
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  description TEXT,
  icon TEXT,                     -- a picture of data/icons («skills/…», without «.png»); NULL: no file
  stigma INTEGER NOT NULL DEFAULT 0  -- a stigma's skill
);
CREATE INDEX skill_internal ON skill (internal_name COLLATE NOCASE);
CREATE INDEX skill_name_key ON skill (name_key);
-- the skill's own text of aidb.ru («Описание»), with its damage: min = max for one number; NULL: the page names none
CREATE TABLE skill_damage (
  skill_id INTEGER PRIMARY KEY,  -- skill.id (aidb's id is the client's)
  text TEXT NOT NULL,
  dmg_min INTEGER,
  dmg_max INTEGER
);

-- an item that teaches a skill (skill_to_learn); its name, level, grade and picture are the item's row
CREATE TABLE skill_book (
  item_id INTEGER PRIMARY KEY,
  skill TEXT,                    -- the client's skill name
  skill_id INTEGER,              -- skill.id; NULL: the client has no skill of that name
  classes TEXT                   -- JSON {class: level from}
);
CREATE INDEX skill_book_skill ON skill_book (skill_id);

-- a stigma stone and the skill it gives
CREATE TABLE stigma (
  item_id INTEGER PRIMARY KEY,
  skill TEXT,                    -- gain_skill1
  skill_id INTEGER,              -- skill.id; NULL: not confirmed
  gain_level INTEGER,            -- the skill's level it gives
  requires TEXT,                 -- JSON [[skill name, skill.id or null, level], …]: the stigmas it needs first
  classes TEXT,                  -- JSON {class: the character's level from}, the client's class columns (fighter, knight, …)
  races TEXT,                    -- race_permitted: «pc_light pc_dark», «pc_light» or «pc_dark»
  shards INTEGER,                -- require_shard: stigma shards to put it in
  ap INTEGER,                    -- abyss_point: abyss points to buy it (advanced stigmas)
  price INTEGER,                 -- price: kinah
  advanced INTEGER NOT NULL DEFAULT 0  -- stigma_type Enhanced…: an advanced stigma
);
CREATE INDEX stigma_skill ON stigma (skill_id);

-- the pets of the client (toypets)
CREATE TABLE pet (
  id INTEGER PRIMARY KEY,
  internal_name TEXT NOT NULL,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  description TEXT,
  functions TEXT,                -- JSON ["warehouse", "looting", …]
  icon TEXT                      -- a picture of data/icons («pets/…»)
);
CREATE INDEX pet_name_key ON pet (name_key);

-- the guide of a quest from aidb.ru (map:46, core/pulse_db/aidb_quests.py): the walk-through, the place, the NPCs of the client's ids,
-- the recommended level; what the client's own tables do not hold. The quest's other fields stay in quest.
CREATE TABLE quest_guide (
  quest_id INTEGER PRIMARY KEY,
  name_en TEXT,
  icon TEXT,                     -- mission (the gold mark) | normal (the blue one)
  category TEXT,                 -- «Миссии», «Обычные» …
  race TEXT,
  classes TEXT,                  -- JSON ["Воин", …]
  level INTEGER,
  rec_level INTEGER,
  repeat TEXT,                   -- «1 раз»
  notes TEXT,                    -- JSON ["Нельзя разделить."]
  zone_id TEXT,                  -- the map the quest lies in (a map_id of the program)
  zone_name TEXT,
  giver TEXT,                    -- npc.id that starts it, NULL when pulse.db does not know the NPC
  giver_name TEXT,
  ender TEXT,
  ender_name TEXT,
  needs TEXT,                    -- JSON [{id, name, count}]: the items the quest asks for
  exp INTEGER, gold INTEGER, abyss INTEGER,
  title TEXT,                    -- the title it gives
  rewards TEXT,                  -- JSON {items: [{id, name, count}], choice: [...]}
  steps TEXT,                    -- JSON [{text, links: [{kind, id, name}]}]: the walk-through
  start TEXT,                    -- JSON {zone, x, y}: the start on the zone's picture, in percents
  source TEXT NOT NULL DEFAULT 'aidb.ru'
);

-- the gear calculator (docs/GEAR_CALC_PLAN.md, core/pulse_db/gear.py): what one can wear, the manastones, the item sets
CREATE TABLE gear_item (
  id INTEGER PRIMARY KEY,        -- item.id
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,        -- lower case, «ё» as «е»: for search
  icon TEXT,
  grade TEXT,
  level INTEGER,
  slot TEXT NOT NULL,            -- main | main_or_sub | sub | head | torso | pants | shoulder | glove | shoes | earring | ring | necklace | belt | wing
  grp TEXT NOT NULL,             -- sword … orb | shield | rb_torso … pl_shoes | head | earring | ring | necklace | belt | wing
  races TEXT,                    -- «pc_light,pc_dark»
  classes TEXT,                  -- JSON ["fighter", …]: who may wear it
  basic TEXT NOT NULL,           -- JSON {stat: value}: damage, attack delay, defence … of the item itself
  bonus TEXT NOT NULL,           -- JSON [[stat, value, percent]]: the bonus_attr lines
  stones INTEGER,                -- manastone slots (the card's), NULL: not known
  stones_bonus INTEGER,          -- of them, the last ones that may be missing
  enchant INTEGER NOT NULL,      -- 1: can be enchanted
  set_id INTEGER                 -- gear_set.id
);
CREATE INDEX gear_item_slot ON gear_item (slot, level);
CREATE TABLE gear_stone (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, icon TEXT, grade TEXT, level INTEGER, stat TEXT NOT NULL, value REAL NOT NULL
);
CREATE TABLE gear_set (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  items TEXT NOT NULL,           -- JSON [item ids]
  bonuses TEXT NOT NULL          -- JSON [{need: pieces (0 = the whole set), stats: [[stat, value, percent]]}]
);

-- the ten sections of «База данных»: their rule and size, and the ids each lists (core/pulse_db/catalog.py RULES)
CREATE TABLE db_section (
  key TEXT PRIMARY KEY,          -- items | weapons | armour | jewels | skill_books | stigmas | titles | pets | quests | recipes
  title TEXT NOT NULL,           -- the menu's name, «Оружие»
  ord INTEGER NOT NULL,
  entity TEXT NOT NULL,          -- the table the ids point to: item | title | pet | quest | recipe
  rule TEXT NOT NULL,
  count INTEGER NOT NULL
);
CREATE TABLE db_section_entry (
  section TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  PRIMARY KEY (section, entity_id)
) WITHOUT ROWID;
