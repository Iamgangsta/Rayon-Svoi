import type { Cost, ResourceId } from './config';

export interface PlayerDTO {
  id: number;
  tgId: string;
  name: string;
  level: number;
  xp: number;
  achievements: string[];
  isAdmin: boolean;
}

export interface BuildingDTO {
  id: number;
  cell: number;
  type: string;
  level: number;
  /** ISO — когда закончится постройка/улучшение, или null */
  buildFinishAt: string | null;
  /** уровень, до которого идёт стройка */
  buildTargetLevel: number | null;
  /** ISO — с какого момента копится продукция */
  lastCollectAt: string;
  /** Сколько сейчас накоплено к сбору (расчётное) */
  pending: Partial<Record<ResourceId, number>>;
  /** Производство в час на текущем уровне (из конфигурации; пусто — не производит) */
  perHour: Cost;
  /** Лимит накопления на текущем уровне с учётом штаба */
  capacity: Cost;
  /** ISO — когда хранилище заполнится и производство остановится; null — не производит/строится */
  fullAt: string | null;
}

/** Публичный профиль соперника: без ресурсов, tg id и прочих личных данных */
export interface RivalDTO {
  player: { name: string; level: number; achievements: string[] };
  district: {
    id: number;
    name: string;
    emblem: string;
    color: string;
    level: number;
    prestige: number;
    rank: number;
    /** Купленные клетки двора (чтобы показать закрытую территорию так же, как у владельца) */
    purchasedCells: number[];
    buildings: {
      cell: number;
      type: string;
      level: number;
      underConstruction: boolean;
      targetLevel: number | null;
    }[];
  };
  gang: {
    name: string;
    emblem: string;
    motto: string;
    level: number;
    authority: number;
    rank: number;
  } | null;
}

export interface DistrictDTO {
  id: number;
  name: string;
  emblem: string;
  color: string;
  level: number;
  /** Престиж района — считается из зданий */
  prestige: number;
  /** Порог престижа следующего уровня (null — максимум) */
  nextLevelAt: number | null;
  buildings: BuildingDTO[];
  /** Купленные закрытые клетки (стартовые 4x4 свободны всегда и тут не перечислены) */
  purchasedCells: number[];
  /** Цена следующей клетки; null — все клетки двора уже открыты */
  nextCellPrice: Cost | null;
}

export interface GangDTO {
  id: number;
  name: string;
  emblem: string;
  motto: string;
  level: number;
  /** Авторитет банды — накоплен зданиями и заданиями */
  authority: number;
  nextLevelAt: number | null;
}

export interface StateDTO {
  player: PlayerDTO;
  resources: Record<ResourceId, number>;
  district: DistrictDTO | null;
  gang: GangDTO | null;
  /** Обучение: этап 1..5 — текущий, 6 — пройдено. Считает и хранит только сервер */
  tutorial: TutorialDTO;
  serverTime: string;
  /** Что именно зачислено этим запросом сбора (только в ответе на сбор) */
  collected?: Cost;
}

export interface TutorialDTO {
  stage: number;
  total: number;
  done: boolean;
}

export interface QuestStateDTO {
  id: string;
  progress: number;
  completed: boolean;
  claimed: boolean;
}

export interface LeaderboardRow {
  rank: number;
  districtId: number;
  name: string;
  emblem: string;
  /** престиж (для районов) или авторитет (для банд) */
  score: number;
  isMe: boolean;
}

export interface LeaderboardDTO {
  metric: 'prestige' | 'authority';
  top: LeaderboardRow[];
  me: LeaderboardRow | null;
}

export interface ChatMessageDTO {
  id: number;
  author: string;
  text: string;
  ts: string;
}

export interface ApiError {
  error: string;
  message: string;
}
