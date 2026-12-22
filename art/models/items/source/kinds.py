"""Виды предметов: id из data/props.json → сборщик и варианты (буквы a, b, c… по порядку)."""
import chest
import props_a
import props_b

KINDS = {
    'chest': (chest.chest, ['на кочке в топи', 'сухой, на земле']),
    'campfire': (props_a.campfire, ['открытый огонь', 'с котелком']),
    'tent': (props_a.tent, ['шатёр', 'двускатная палатка']),
    'well': (props_a.well, ['дранка, ведро на бортике', 'черепица, ведро на верёвке']),
    'market_stall': (props_b.stall, ['овощи', 'хлеб и сыр', 'посуда', 'ткани']),
    'cart': (props_b.cart, ['сено', 'мешки, бочка, ящики', 'дрова']),
    'fence': (props_b.fence, ['плетень', 'с крынкой', 'с вьюнком']),
    'haystack': (props_a.haystack, ['стог на жерди', 'копна с вилами']),
}
