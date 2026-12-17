// Вся магия для мира в одном месте (перенос src/spell/kit.ts и load.ts): книга блоков, действие в мире, вид,
// мастерство, реакции, оружие, предметы, рост. Игра в Unity загружает его один раз:
//   var kit = MagicKit.Load(DataFiles.FromFolder("…/data"));
//   var scene = kit.Cast("FLAME-ORB-THROW-FORWARD");

using System.Collections.Generic;
using System.Linq;
using OpenFW.Core;

namespace OpenFW.Spell
{
    /// <summary>Заклинание врага-мага: результат и виды действий; Error — почему врагу так колдовать нельзя.</summary>
    public sealed class EnemySpell
    {
        public string Error;
        public SceneCast Result;
        public List<string> Kinds;
    }

    /// <summary>След заклинания в мире; Impact = null — Why объясняет, почему ничего не вышло.</summary>
    public sealed class ImpactResult
    {
        public WorldImpact Impact;
        public string Why;
    }

    /// <summary>Оружие для мира: обычный удар и приёмы с бонусом мастерства.</summary>
    public sealed class KitWeapon
    {
        private readonly List<TagReaction> _reactions;

        public Weapon Weapon { get; }
        public WeaponKind Kind { get; }

        internal KitWeapon(Weapon weapon, WeaponKind kind, List<TagReaction> reactions)
        {
            Weapon = weapon;
            Kind = kind;
            _reactions = reactions;
        }

        public StrikeResult Hit(IEnumerable<string> targetTags) => Weapons.Strike(Weapon, targetTags, _reactions);

        /// <summary>Приём по номеру; нет такого — null.</summary>
        public MoveUse Use(int index, ArmsBonus bonus = null) => UseMove(Kind.Moves.ElementAtOrDefault(index), bonus);

        /// <summary>Приём по id; нет такого — null.</summary>
        public MoveUse Use(string id, ArmsBonus bonus = null) => UseMove(Kind.Moves.Find(m => m.Id == id), bonus);

        private MoveUse UseMove(Move move, ArmsBonus bonus) => move == null ? null : Weapons.Use(Weapon, move, _reactions, bonus);
    }

    public sealed class MagicKit
    {
        private readonly Dictionary<string, TagReaction> _reactionById = new Dictionary<string, TagReaction>();
        private Dictionary<string, string> _tagNames;

        public BlockBook Book { get; private set; }
        public MagicWorldRules WorldRules { get; private set; }
        public MagicVisualRules VisualRules { get; private set; }
        public MasteryRules MasteryRules { get; private set; }
        public ArmsMasteryRules ArmsRules { get; private set; }
        public ItemRules ItemRules { get; private set; }
        public GrowthRules GrowthRules { get; private set; }
        public List<TagReaction> Reactions { get; private set; }
        public List<Weapon> WeaponList { get; private set; }
        public List<WeaponKind> WeaponKinds { get; private set; }

        private MagicKit() { }

        /// <summary>Прочитать и проверить все данные магии; ошибка данных — MagicDataException со списком.</summary>
        public static MagicKit Load(DataFiles files)
        {
            var tags = files.Read("tags.json")["names"];
            var states = files.Read("combat.json")["states"].Keys;
            var weapons = files.Read("weapons.json");

            var kit = new MagicKit { Book = OpenFW.Spell.Book.Load(files), _tagNames = DataCheck.StringMap(tags) };
            kit.Reactions = Weapons.CreateReactions(files.Read("reactions.json"), tags.Keys);
            foreach (var r in kit.Reactions) kit._reactionById[r.Id] = r;
            kit.WorldRules = MagicWorldRules.Create(files.Read("magic/world.json"), kit.Book, tags.Keys, kit._reactionById.Keys, states);
            kit.VisualRules = MagicVisualRules.Create(files.Read("magic/visual.json"), kit.Book);
            kit.MasteryRules = Mastery.CreateRules(files.Read("magic/mastery.json"));
            kit.WeaponList = Weapons.Create(weapons, tags.Keys);
            kit.WeaponKinds = Weapons.CreateKinds(weapons, states);
            kit.ArmsRules = ArmsMasteryRules.Create(weapons["mastery"]);
            kit.ItemRules = ItemRules.Create(files.Read("magic/items.json"), kit.Book.World.AspectOrder, kit.WeaponList);
            kit.GrowthRules = Growth.CreateRules(files.Read("growth.json"), kit.WeaponKinds.Select(k => k.Id));
            return kit;
        }

        /// <summary>Откуда берутся блоки (learning.json): точки — из area.json, враги — из combat.json.</summary>
        public LearningRules LoadLearning(DataFiles files) => LearningRules.Create(
            files.Read("magic/learning.json"),
            Book,
            files.Read("area.json")["points"].Items.Select(p => Js.Str(p["id"])),
            files.Read("combat.json")["enemies"].Items.Select(e => Js.Str(e["id"])));

        // --- Заклинания ---

        /// <summary>Заклинание целиком: ядро + перевод для сцены и мира.</summary>
        public SceneCast Cast(string text, CastOptions options = null) => ToScene(OpenFW.Spell.Cast.Spell(text, Book, options));

        /// <summary>Уже посчитанное заклинание (например, Mastery.CastAsMage) → для сцены и мира.</summary>
        public SceneCast ToScene(SpellCast c) => Scene.From(c, Book, WorldRules, VisualRules, ReactionById);

        /// <summary>След заклинания в мире — для головоломок.</summary>
        public ImpactResult Impact(string text, CastOptions options = null)
        {
            var c = OpenFW.Spell.Cast.Spell(text, Book, options);
            var impact = SpellEffects.Impact(c, Book, WorldRules, ReactionById);
            return impact != null
                ? new ImpactResult { Impact = impact }
                : new ImpactResult { Why = $"заклинание ничего не принесло в мир: {c.Run.Oddities.FirstOrDefault()?.Text ?? "пусто"}" };
        }

        /// <summary>Заклинание врага-мага — без броска на сбой: враг колдует своё, выученное.</summary>
        public EnemySpell ForEnemy(string text)
        {
            var s = Cast(text);
            var odd = s.Spell.Run.Oddities.FirstOrDefault();
            if (odd != null) return new EnemySpell { Error = $"странность: {odd.Text}" };
            if (s.Empty) return new EnemySpell { Error = "ничего не делает в мире" };
            // Запись — как в combat.json, а не каноническая: по ней враг выбирает заклинание и его подсматривают.
            s.Chain = text;
            return new EnemySpell { Result = s, Kinds = Scene.Kinds(s) };
        }

        // --- Оружие, предметы, метки ---

        /// <summary>Оружие по id; нет такого — null.</summary>
        public KitWeapon Arm(string id)
        {
            var w = WeaponList.Find(x => x.Id == id);
            return w == null ? null : new KitWeapon(w, WeaponKinds.Find(k => k.Id == w.Kind), Reactions);
        }

        /// <summary>Что действует при оружии (null — руки пусты) и надетых предметах: в CastOptions.Gear и Pool.</summary>
        public Gear GearFor(string weaponId, IEnumerable<string> items)
        {
            var arm = Arm(weaponId);
            return Gear.For(ItemRules, arm?.Weapon, arm?.Kind, items);
        }

        /// <summary>Запас маны мага уровня level (враги-маги — 0); extra — мана предметов (Gear.Mana).</summary>
        public PoolRules Pool(double level = 0, double extra = 0) => new PoolRules
        {
            Max = MasteryRules.PoolBase + MasteryRules.PoolPerLevel * level + extra,
            Regen = MasteryRules.PoolRegen,
            RegenDelay = MasteryRules.PoolRegenDelay,
        };

        /// <summary>Метки по свойствам ступенями (броня — warrior.json → armor → props).</summary>
        public List<string> PropTags(Props props) => SpellEffects.PropTags(props, WorldRules);

        /// <summary>Название метки для текстов (tags.json → names).</summary>
        public string TagName(string tag) => _tagNames.TryGetValue(tag, out var name) ? name : tag;

        /// <summary>Реакции двух наборов меток.</summary>
        public List<TagReaction> React(IEnumerable<string> a, IEnumerable<string> b) => Weapons.FindReactions(a, b, Reactions);

        public TagReaction ReactionById(string id) => _reactionById.TryGetValue(id, out var r) ? r : null;
    }
}
