// Таблицы data/*.json для игры: ядро C# (OpenFW.Core) в Play читает их так же, как тесты и песочница.
//
// Unity отдаёт игре файлы только из проекта, а в собранной игре — из StreamingAssets. Поэтому импорт долины
// копирует data/ репозитория (только .json, с подпапками) в Assets/StreamingAssets/OpenFW/data — новые и
// изменённые файлы, лишние удаляет. Копию руками не правят: правят data/ в репозитории, npm run terrain, импорт.
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEngine;

namespace OpenFW.Import
{
    public static class GameDataSync
    {
        /// <summary>Куда копируются таблицы — то же место ищет OpenFW.Game.GameWorld (Application.streamingAssetsPath).</summary>
        public const string Target = "Assets/StreamingAssets/OpenFW/data";

        /// <summary>Копирует data/*.json; возвращает число изменённых файлов или −1, если папки data нет.</summary>
        public static int Sync(string source)
        {
            if (string.IsNullOrEmpty(source) || !Directory.Exists(source)) return -1;
            string target = Path.Combine(Path.GetDirectoryName(Application.dataPath), Target);
            Directory.CreateDirectory(target);
            HashSet<string> keep = new HashSet<string>();
            int changed = 0;
            foreach (string file in Directory.GetFiles(source, "*.json", SearchOption.AllDirectories))
            {
                string rel = file.Substring(source.Length).TrimStart('/', '\\').Replace('\\', '/');
                keep.Add(rel);
                string dst = Path.Combine(target, rel);
                if (File.Exists(dst) && File.ReadAllText(dst) == File.ReadAllText(file)) continue;
                Directory.CreateDirectory(Path.GetDirectoryName(dst));
                File.Copy(file, dst, true);
                changed++;
            }
            // Удалённые из data/ — убрать и из копии, чтобы игра не читала устаревшее.
            foreach (string file in Directory.GetFiles(target, "*.json", SearchOption.AllDirectories))
            {
                string rel = file.Substring(target.Length).TrimStart('/', '\\').Replace('\\', '/');
                if (keep.Contains(rel)) continue;
                File.Delete(file);
                if (File.Exists(file + ".meta")) File.Delete(file + ".meta");
                changed++;
            }
            if (changed > 0) AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
            return changed;
        }
    }
}
