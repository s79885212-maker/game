// Где лежат данные и golden-файлы: ищем корень репозитория вверх от папки тестов (там data/magic/blocks.json).
// Golden строит `npm run golden` (tools/golden.ts) → build/golden/*.json; нет файла — тест падает с подсказкой.

using System.IO;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.Tests
{
    public static class Golden
    {
        private static string _data;
        private static BlockBook _book;
        private static Json _spell;
        private static Json _bookCases;
        private static Json _magic;
        private static MagicKit _kit;
        private static LearningRules _learning;

        /// <summary>Папка data/ репозитория игры.</summary>
        public static string DataDir
        {
            get
            {
                if (_data != null) return _data;
                _data = DataFiles.FindDataFolder(TestContext.CurrentContext.TestDirectory);
                if (_data == null) Assert.Fail("Не найдена папка data/ с magic/blocks.json выше папки тестов");
                return _data;
            }
        }

        public static string RepoRoot => Directory.GetParent(DataDir).FullName;

        /// <summary>Книга блоков из настоящих data/magic/*.json.</summary>
        public static BlockBook Book => _book ??= OpenFW.Spell.Book.Load(DataFiles.FromFolder(DataDir));

        public static Json Read(string name)
        {
            var path = Path.Combine(RepoRoot, "build", "golden", name);
            if (!File.Exists(path)) Assert.Fail($"Нет {path}. Сначала выгрузите эталон: npm run golden");
            return JsonReader.Parse(File.ReadAllText(path));
        }

        public static Json Spell => _spell ??= Read("spell.json");
        public static Json BookCases => _bookCases ??= Read("book.json");
        public static Json Magic => _magic ??= Read("magic.json");

        /// <summary>Вся магия из настоящих data/*.json.</summary>
        public static MagicKit Kit => _kit ??= MagicKit.Load(DataFiles.FromFolder(DataDir));
        public static LearningRules LearningRules => _learning ??= Kit.LoadLearning(DataFiles.FromFolder(DataDir));
    }
}
