export type ConceptAction = 'yard' | 'gang' | 'events' | 'market' | 'profile' | 'chat' | 'unavailable';

type Hotspot = {
  label: string;
  action: ConceptAction;
  left: number;
  top: number;
  width: number;
  height: number;
};

const HOTSPOTS: Hotspot[] = [
  { label: 'Профиль игрока', action: 'profile', left: 0.7, top: 1.0, width: 23, height: 14 },
  { label: 'Stars', action: 'market', left: 28.0, top: 1.0, width: 13, height: 7 },
  { label: 'TON', action: 'market', left: 42.3, top: 1.0, width: 13, height: 7 },
  { label: 'Турниры', action: 'events', left: 68.0, top: 0.8, width: 6.2, height: 10.5 },
  { label: 'Боевой пропуск', action: 'events', left: 74.4, top: 0.8, width: 6.2, height: 10.5 },
  { label: 'Награды', action: 'events', left: 80.8, top: 0.8, width: 6.2, height: 10.5 },
  { label: 'Почта', action: 'unavailable', left: 87.2, top: 0.8, width: 6.2, height: 10.5 },
  { label: 'Настройки', action: 'unavailable', left: 93.6, top: 0.8, width: 6.0, height: 10.5 },
  { label: 'Основной квест', action: 'events', left: 0.7, top: 18.5, width: 18.5, height: 9.0 },
  { label: 'Путь героя', action: 'events', left: 0.7, top: 28.0, width: 18.5, height: 8.0 },
  { label: 'Клан — задание', action: 'gang', left: 0.7, top: 36.0, width: 18.5, height: 8.0 },
  { label: 'Магазин', action: 'market', left: 27.5, top: 19.0, width: 10.5, height: 12.0 },
  { label: 'Аукцион', action: 'market', left: 19.0, top: 35.0, width: 11.0, height: 12.0 },
  { label: 'Клан', action: 'gang', left: 44.0, top: 12.0, width: 11.5, height: 11.0 },
  { label: 'Турнир', action: 'events', left: 62.0, top: 19.0, width: 11.5, height: 12.0 },
  { label: 'Кузница', action: 'profile', left: 77.0, top: 30.0, width: 12.0, height: 12.0 },
  { label: 'Рейд', action: 'events', left: 28.0, top: 55.0, width: 11.5, height: 12.0 },
  { label: 'Прокачка', action: 'profile', left: 59.0, top: 57.0, width: 12.0, height: 12.0 },
  { label: 'Гараж', action: 'profile', left: 79.0, top: 56.0, width: 12.0, height: 12.0 },
  { label: 'Боевой пропуск — карточка', action: 'events', left: 89.5, top: 12.0, width: 9.5, height: 23.0 },
  { label: 'Бесплатный подарок', action: 'events', left: 89.5, top: 36.0, width: 9.5, height: 18.0 },
  { label: 'Главный двор', action: 'yard', left: 0.8, top: 86.0, width: 11.5, height: 12.5 },
  { label: 'Герой', action: 'profile', left: 13.0, top: 86.0, width: 11.5, height: 12.5 },
  { label: 'Инвентарь', action: 'unavailable', left: 25.3, top: 86.0, width: 11.5, height: 12.5 },
  { label: 'Квесты', action: 'events', left: 37.5, top: 86.0, width: 11.5, height: 12.5 },
  { label: 'Друзья', action: 'unavailable', left: 49.8, top: 86.0, width: 11.5, height: 12.5 },
  { label: 'Чат', action: 'chat', left: 62.0, top: 86.0, width: 11.5, height: 12.5 },
  { label: 'Рейтинг', action: 'events', left: 74.3, top: 86.0, width: 11.5, height: 12.5 },
  { label: 'Путь', action: 'unavailable', left: 86.5, top: 86.0, width: 6.0, height: 12.5 },
  { label: 'Магазин — нижняя кнопка', action: 'market', left: 92.8, top: 86.0, width: 6.5, height: 12.5 },
];

export function createConceptScreen(onAction: (action: ConceptAction, label: string) => void): HTMLElement {
  const screen = document.createElement('section');
  screen.className = 'concept-screen';
  screen.setAttribute('aria-label', 'Главный экран по утверждённому концепту');

  const frame = document.createElement('div');
  frame.className = 'concept-screen__frame';

  const art = document.createElement('img');
  art.className = 'concept-screen__art';
  art.src = `${import.meta.env.BASE_URL}art/concept-main-screen.webp`;
  art.alt = 'Утверждённый концепт главного экрана РАЙОН: СВОИ';
  art.draggable = false;
  art.addEventListener('error', () => {
    screen.classList.add('concept-screen--asset-missing');
    art.alt = 'Не найден файл art/concept-main-screen.webp';
  }, { once: true });

  const controls = document.createElement('div');
  controls.className = 'concept-screen__controls';
  for (const item of HOTSPOTS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'concept-screen__hotspot';
    button.setAttribute('aria-label', item.label);
    button.title = item.label;
    button.style.left = `${item.left}%`;
    button.style.top = `${item.top}%`;
    button.style.width = `${item.width}%`;
    button.style.height = `${item.height}%`;
    button.addEventListener('click', () => onAction(item.action, item.label));
    controls.append(button);
  }

  frame.append(art, controls);
  screen.append(frame);
  return screen;
}
