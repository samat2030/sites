# Block Blast Evolution Arena
Браузерная лаборатория эволюции нейросетей. Открывается на GitHub Pages без Node.js.

- 8×8 поле, полимино фиксированной ориентации, одновременная очистка линий.
- Сеть 139→128→64→3, ReLU/ReLU/Sigmoid; invalid move немедленно завершает партию.
- Seed-генератор, конфигурируемая стартовая система очков, batch-эволюция, элитизм и мутации.
- Ограниченное число Web Workers, IndexedDB, импорт/экспорт BBEA v1.
- Unit tests: `tests/index.html`.

Формула очков — настраиваемая начальная модель, не претензия на точную формулу оригинальной игры. URL: https://samat2030.github.io/sites/blockblast_evolution/