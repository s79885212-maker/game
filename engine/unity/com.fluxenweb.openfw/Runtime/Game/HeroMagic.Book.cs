// Гримуар героя в игре (третья часть HeroMagic): слоты берутся из Grimoire, маг узнаёт блоки по ходу игры и всё это сохраняется.
// Правила — Core/Spell/Grimoire.cs (dotnet test); здесь только связка с боем и миром:
//   учёба и находки — подошёл к точке (learning.json → teach/find, visitRadius), подсмотреть — враг-маг начал каст,
//   опыты — после каста (что получилось, чем колдовал, какие реакции с миром). Экран гримуара и круг — GrimoireView.cs.
using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Game
{
    public partial class HeroMagic
    {
        [Tooltip("Сохранять гримуар и знания мага на диск (Application.persistentDataPath/openfw-grimoire.json)")] public bool saveGrimoire = true;

        /// <summary>Сборка, сохранённые заклинания, слоты и знания мага (null — ядро ещё грузится).</summary>
        public Grimoire Grimoire { get; private set; }
        /// <summary>Слот — готовое заклинание (свиток): колдуется со штрафом; по порядку Slots.</summary>
        public readonly List<bool> SlotReady = new List<bool>();

        // Раз в столько секунд проверяем, не подошёл ли маг к точке учёбы или находки.
        const double VisitEvery = 0.25;
        // Не чаще раза в столько секунд пишем гримуар на диск.
        const double SaveEvery = 2;
        // Подойти к точке «ближе visitRadius» — а проверяем с запасом, как в песочнице.
        const double VisitSlack = 3;

        int syncedVersion = -1;
        double nextVisit, nextSave;
        // Текст последнего записанного (или прочитанного) роста — по нему видно, что изменилось.
        string savedProgress;
        CastFacts chargingFacts;
        readonly List<KeyValuePair<string, Vec2>> gifts = new List<KeyValuePair<string, Vec2>>();
        readonly HashSet<string> peeked = new HashSet<string>();

        /// <summary>Оружие и предметы мага в руках: руки заняты двуручным без посоха — стабильность ниже (kit.GearFor). И в касте, и в предпросмотре гримуара.</summary>
        public Gear GearNow() => core.Kit.GearFor(Arms.Weapon.Weapon.Id, NoItems);

        void InitBook(GameCore c)
        {
            LearningRules rules = c.LearningRules;
            Grimoire = new Grimoire(c.Kit.Book, rules, keys.Count, game.progress);
            if (saveGrimoire) GrimoireStore.Load(Grimoire, game.progress);
            Grimoire.FillStart(c.StartSlots);
            var ids = new HashSet<string>(rules.Teach.Concat(rules.Find).Select(g => g.Point));
            foreach (OpenFW.World.AreaPoint p in c.Area.Points)
            {
                if (p.Id != null && ids.Contains(p.Id)) gifts.Add(new KeyValuePair<string, Vec2>(p.Id, p.Pos));
            }
            SyncSlots();
        }

        /// <summary>Слоты для кнопок и HUD (запись, готовность, вид без мастерства) — заново, только когда гримуар изменился.</summary>
        void SyncSlots()
        {
            if (Grimoire == null || Grimoire.Version == syncedVersion) return;
            syncedVersion = Grimoire.Version;
            var oldChains = new List<string>(Slots);
            var oldInfo = new List<SceneCast>(SlotInfo);
            Slots.Clear();
            SlotInfo.Clear();
            SlotReady.Clear();
            for (int i = 0; i < keys.Count; i++)
            {
                SlotSpell s = i < Grimoire.Slots.Length ? Grimoire.Slots[i] : null;
                Slots.Add(s?.Chain);
                SlotReady.Add(s != null && s.Ready);
                // Та же запись, что была, — вид не пересчитываем.
                bool same = s != null && i < oldChains.Count && oldChains[i] == s.Chain && oldInfo[i] != null;
                SlotInfo.Add(s == null ? null : same ? oldInfo[i] : core.Kit.Cast(s.Chain));
            }
        }

        /// <summary>Раз в четверть секунды: учёба у точек; раз в пару секунд — запись на диск.</summary>
        void BookTick(double now)
        {
            if (Grimoire == null || now < nextVisit) return;
            nextVisit = now + VisitEvery;
            Vector2 at = ToArea(transform.position);
            double near = core.LearningRules.VisitRadius + VisitSlack;
            foreach (KeyValuePair<string, Vec2> g in gifts)
            {
                if (Geo.Hypot(g.Value.X - at.x, g.Value.Z - at.y) < near) Announce(Grimoire.Visit(g.Key));
            }
            if (saveGrimoire && now >= nextSave) SaveBook(now);
        }

        /// <summary>Что изменилось, то и пишем: гримуар — по Dirty, рост — когда текст сохранения другой.</summary>
        void SaveBook(double now)
        {
            nextSave = now + SaveEvery;
            if (Grimoire.Dirty) GrimoireStore.Save(Grimoire);
            SaveProgress();
        }

        /// <summary>Рост героя: мастерство заклинаний и оружия, стиль, тело (Core/Spell/ProgressSave.cs).</summary>
        void SaveProgress()
        {
            if (Mage == null || Arms == null) return;
            string text = new ProgressSave { Mage = Mage, Arms = Arms.Arms, Growth = Arms.Progress }.ToText();
            if (text != savedProgress && ProgressStore.Save(text)) savedProgress = text;
        }

        void OnDisable()
        {
            if (!saveGrimoire) return;
            if (Grimoire != null && Grimoire.Dirty) GrimoireStore.Save(Grimoire);
            SaveProgress();
        }

        /// <summary>Что маг узнал — в журнал.</summary>
        void Announce(Learned l)
        {
            string said = Grimoire.Describe(l);
            if (said != null) Log.Add(said, Palette.Good);
        }

        /// <summary>Враг-маг колдует на глазах: блоки можно подсмотреть, а само заклинание — собрать самому.</summary>
        void Seen(Enemy e)
        {
            string chain = e.Action.Spell.Chain;
            Announce(Grimoire.Peek(e.Kind.Id, chain));
            if (peeked.Add(chain)) Log.Add(e.Kind.Name + " колдует: " + chain, Palette.Info);
        }

        /// <summary>Что получилось и чем колдовали — для опытов (реакции с миром добавляет Reacted).</summary>
        static CastFacts FactsOf(SpellCast spell)
        {
            var f = new CastFacts();
            foreach (Thing t in spell.Run.Things) if (t.Material != null) f.Made.Add(t.Material);
            foreach (PhenomenonPower p in spell.Phenomena) f.Used.Add(p.Id);
            return f;
        }

        static void Reacted(CastFacts facts, ImpactReport r)
        {
            if (facts == null || r == null) return;
            foreach (TagReaction x in r.Reactions) facts.Reactions.Add(x.Id);
        }

        string PointName(string id)
        {
            OpenFW.World.AreaPoint p = core.Area.Points.Find(q => q.Id == id);
            return p != null && !string.IsNullOrEmpty(p.Name) ? p.Name : id;
        }

        string EnemyName(string id)
        {
            foreach (Enemy e in core.Combat.Enemies.List) if (e.Kind.Id == id) return e.Kind.Name;
            return id;
        }
    }
}
