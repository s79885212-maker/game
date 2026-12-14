// Настройки импорта моделей из art/models (Assets/OpenFW/Models): меш читаемый (Read/Write), иначе PropBuilder
// не сольёт уровни деревьев россыпи в один меш для Terrain. Атлас листвы природы (nature/textures): мип-уровни
// сохраняют покрытие по альфе — крона вдали не редеет и не «тает» (порог 0,5, как _Cutoff в OpenFW/ToonNature).
// Остальное — по умолчанию Unity. Не проверено в Unity на момент написания.
using UnityEditor;

namespace OpenFW.Import
{
    public class ModelImport : AssetPostprocessor
    {
        void OnPreprocessModel()
        {
            if (!assetPath.StartsWith(ModelLibrary.Root + "/")) return;
            ModelImporter importer = assetImporter as ModelImporter;
            if (importer != null) importer.isReadable = true;
        }

        void OnPreprocessTexture()
        {
            if (!assetPath.StartsWith(ModelLibrary.Root + "/nature/textures/")) return;
            TextureImporter t = assetImporter as TextureImporter;
            if (t == null) return;
            t.alphaIsTransparency = true;
            t.mipmapEnabled = true;
            t.mipMapsPreserveCoverage = true;
            t.alphaTestReferenceValue = 0.5f;
            t.wrapMode = UnityEngine.TextureWrapMode.Clamp;
        }
    }
}
