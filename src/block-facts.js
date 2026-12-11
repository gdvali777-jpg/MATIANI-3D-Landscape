import { tr } from './i18n-rtl.js';
import { PROJECT } from './project.config.js';

// Matiani info card (Info Card / მატიანი_ინფოქარდი.docx). Numbers are copied from it, not calculated,
// except the residential floors, apartment count and mix, which follow the biograpi.ge catalogue (floors 6–29, 360).
// Location and amenities come first. Parking is not shown on this site. Offices and commercial space are labels only.
const L = (ka, en, ru) => ({ ka, en, ru, he: tr('he', en), ar: tr('ar', en) });
const S = (text) => L(text, text, text);
const row = (label, lines) => ({ label, lines });
const group = (title, rows) => ({ title, rows });

const facts = [
  group(L('მდებარეობა', 'Location', 'Расположение'), [
    row(L('მისამართი', 'Address', 'Адрес'), [PROJECT.address]),
    row(L('რუკა', 'Map', 'Карта'), [{ ...S(PROJECT.map.google), href: PROJECT.map.google }]),
  ]),
  group(L('ინფრასტრუქტურა', 'Amenities', 'Инфраструктура'), [
    row(L('ლობი', 'Lobby', 'Лобби'), [L('მიწისპირა სართულზე, კონსიერჟის მომსახურებით', 'Ground floor, with concierge', 'Цокольный этаж, с консьержем')]),
    row(L('საცურაო აუზი და ფიტნეს დარბაზი', 'Pool and gym', 'Бассейн и фитнес-зал'), [L('მე-4 სართული', 'Floor 4', '4-й этаж')]),
    row(L('გამწვანებული ტერასა', 'Green terrace', 'Озеленённая терраса'), [L('2200 მ², +28.40 ნიშნული, მე-5 სართული', '2,200 m², level +28.40, floor 5', '2200 м², отметка +28,40, 5-й этаж')]),
    row(L('პადელის კორტი', 'Padel court', 'Корт для падела'), [S('1')]),
    row(L('ლიფტები', 'Lifts', 'Лифты'), [L('საცხოვრებელი ნაწილი: 2 სამგზავრო, 2 სატვირთო', 'Residential part: 2 passenger, 2 goods', 'Жилая часть: 2 пассажирских, 2 грузовых')]),
    row(L('კიბის უჯრედი', 'Stair cores', 'Лестничные клетки'), [S('2')]),
    row(L('მიწისპირა სართულზე', 'On the ground floor', 'На цокольном этаже'), [L('კაფე-რესტორანი, აფთიაქი, საქართველოს ბანკი (სოლო), გუდვილი', 'Café-restaurant, pharmacy, Bank of Georgia (SOLO), Goodwill', 'Кафе-ресторан, аптека, Банк Грузии (SOLO), Goodwill')]),
  ]),
  group(L('სართულიანობა', 'Storeys', 'Этажность'), [
    row(L('მიწისქვეშა', 'Below ground', 'Подземных'), [S('2')]),
    row(L('საცხოვრებელი', 'Residential', 'Жилые'), [L('სართულები 6–29', 'Floors 6–29', 'Этажи 6–29')]),
  ]),
  group(L('ფუნქციები', 'Uses', 'Назначение'), [
    row(L('კომერციული სივრცე', 'Commercial space', 'Коммерческие площади'), [
      L('მიწისპირა სართული, 2735 მ² (მხოლოდ წარწერა)', 'Ground floor, 2,735 m² (label only)', 'Цокольный этаж, 2735 м² (только подпись)'),
    ]),
    row(L('ოფისები', 'Offices', 'Офисы'), [L('მე-4 და მე-5 სართული (მხოლოდ წარწერა)', 'Floors 4 and 5 (label only)', '4-й и 5-й этажи (только подпись)')]),
    row(L('საცხოვრებელი', 'Residential', 'Жильё'), [
      L('სართულზე 15 ბინა, სულ 360 ბინა', '15 apartments a floor, 360 in all', '15 квартир на этаже, всего 360'),
      L('სართულზე: 2 სტუდიო, 11 ერთსაძინებლიანი, 1 ორსაძინებლიანი, 1 სამსაძინებლიანი', 'Each floor: 2 studios, 11 one-bedroom, 1 two-bedroom, 1 three-bedroom', 'На этаже: 2 студии, 11 с одной спальней, 1 с двумя, 1 с тремя'),
    ]),
    row(L('ჭერის სიმაღლე', 'Ceiling height', 'Высота потолка'), [L('3,00 მ', '3.00 m', '3,00 м')]),
  ]),
  group(L('ფასადი', 'Facade', 'Фасад'), [
    row(L('პედესტალი', 'Podium', 'Подиум'), [L('ტერაკოტა, პერფორირებული პანელები', 'Terracotta, perforated panels', 'Терракота, перфорированные панели')]),
    row(L('საცხოვრებელი ნაწილი', 'Residential part', 'Жилая часть'), [L('ალუმინის კომპოზიტური პანელი', 'Aluminium composite panel', 'Алюминиевая композитная панель')]),
  ]),
];

export const BLOCK_FACT_IDS = ['MT'];
export const BLOCK_FACTS = { MT: facts };

export function factLine(line, lang) {
  if (!line) return '';
  return line[lang] || line.en || line.ka || '';
}
