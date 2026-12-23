// Картинки моделей — по одной на файл. Модели ссылаются на общие атласы (дома, предметы, листва), а загрузчик
// three.js качает и раскодирует картинку заново для каждой модели: долина тянула так 400 МБ повторов.
// Здесь картинка с одним адресом грузится один раз, и все модели получают одну и ту же текстуру.

/** Адрес картинки + как её повторять и сглаживать (sampler) → обещание текстуры. */
const shared = new Map();

/** Подключает общие картинки к загрузчику GLTFLoader и возвращает его же. */
export function shareTextures(loader) {
  return loader.register((parser) => ({
    name: 'openfw-shared-textures',
    loadTexture(index) {
      const { json, options } = parser;
      const def = json.textures[index];
      const uri = json.images?.[def.source]?.uri;
      // Картинка внутри самой модели или сжатая особым способом — пусть грузит сам загрузчик.
      if (!uri || uri.startsWith('data:') || def.extensions) return null;
      const url = new URL(uri, new URL(options.path || './', location.href)).href;
      const key = `${url}|${JSON.stringify(json.samplers?.[def.sampler] ?? {})}`;
      if (!shared.has(key)) shared.set(key, parser.loadTextureImage(index, def.source, parser.textureLoader));
      return shared.get(key);
    },
  }));
}
