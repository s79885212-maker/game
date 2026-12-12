// Чтение файлов data/*.json. Откуда брать текст, решает вызывающий: с диска (dotnet, редактор Unity)
// или из ресурсов игры (TextAsset, StreamingAssets) — ядро от этого не зависит.

using System;
using System.IO;

namespace OpenFW.Core
{
    public sealed class DataFiles
    {
        private readonly Func<string, string> _read;
        private readonly string _where;

        /// <param name="read">Текст файла по пути относительно data/ (например, magic/blocks.json).</param>
        /// <param name="where">Где лежат данные — для сообщений об ошибках.</param>
        public DataFiles(Func<string, string> read, string where = "data")
        {
            _read = read;
            _where = where;
        }

        /// <summary>Данные из папки на диске (обычно data/ в корне проекта).</summary>
        public static DataFiles FromFolder(string dataDir) =>
            new DataFiles(rel => File.ReadAllText(Path.Combine(dataDir, rel)), dataDir);

        /// <summary>
        /// Папка data/ рядом с start или выше по дереву (тесты запускаются из bin/…).
        /// Нет такой — null.
        /// </summary>
        public static string FindDataFolder(string start)
        {
            for (var dir = new DirectoryInfo(start); dir != null; dir = dir.Parent)
            {
                var data = Path.Combine(dir.FullName, "data");
                if (File.Exists(Path.Combine(data, "magic", "blocks.json"))) return data;
            }
            return null;
        }

        /// <summary>Прочитать и разобрать файл; не вышло — исключение с путём (как readJson в load.ts).</summary>
        public Json Read(string rel)
        {
            try
            {
                return JsonReader.Parse(_read(rel));
            }
            catch (Exception err)
            {
                throw new InvalidDataException($"Не удалось прочитать {_where}/{rel}: {err.Message}", err);
            }
        }
    }
}
