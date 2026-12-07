import type { Card } from '../../game/types'

/** Six Archons expansion. Data-only until all triggered abilities and tokens are implemented. */
export const sixArchonCards: Card[] = [
  {
    "id": "C125",
    "name": "風神・ウェンティ",
    "element": "anemo",
    "cost": 6,
    "attack": 3,
    "health": 5,
    "region": [
      "モンド"
    ],
    "description": "自分の場のフォロワーすべては「守護を無視して攻撃できる」をもつ。\n【元素スキル：高天の歌】コスト：PP2\n相手の場のフォロワーすべてに風元素1ダメージ。\n【元素爆発：風神の詩】コスト：元素エネルギー_3\n「暴風の目」を1つ自分の場に出す。\n【暴風の目】カウントダウン_2。自分のターン終了時、相手の場のフォロワーすべてに風元素1ダメージ。初めて拡散した元素を記録し、その後の攻撃は記録した元素になる。",
    "elementalSkill": {
      "name": "高天の歌",
      "ppCost": 2,
      "effects": []
    },
    "elementalBurst": {
      "name": "風神の詩",
      "energyCost": 3,
      "effects": []
    },
    "type": "follower",
    "rarity": "legendary",
    "traits": [
      "神"
    ],
    "implementationStatus": "data_only"
  },
  {
    "id": "C126",
    "name": "岩神・鍾離",
    "element": "geo",
    "cost": 5,
    "attack": 3,
    "health": 6,
    "region": [
      "璃月"
    ],
    "description": "【ファンファーレ】自分のリーダーは「クレスト：岩神・鍾離」をもつ。\n【元素スキル：地心】コスト：PP2\n「岩柱」を1つ自分の場に出す。自分のリーダーは通常シールド2を得る。\n【元素爆発：天星】コスト：元素エネルギー_4\n相手の場のフォロワーすべてに岩元素3ダメージ。次の相手のターン終了時まで攻撃できなくする。\n【クレスト：岩神・鍾離】自分のターン終了時、自分の手札が2枚以下なら自分のデッキから2枚引き、このクレストを破壊する。",
    "elementalSkill": {
      "name": "地心",
      "ppCost": 2,
      "effects": []
    },
    "elementalBurst": {
      "name": "天星",
      "energyCost": 4,
      "effects": []
    },
    "type": "follower",
    "rarity": "legendary",
    "traits": [
      "神"
    ],
    "implementationStatus": "data_only"
  },
  {
    "id": "C127",
    "name": "雷神・雷電将軍",
    "element": "electro",
    "cost": 5,
    "attack": 3,
    "health": 5,
    "region": [
      "稲妻"
    ],
    "description": "【ファンファーレ】「無想の一太刀」1枚を自分の手札に加える。\n【元素スキル：神変・悪曜開眼】コスト：PP2\n自分の元素エネルギーを1追加。自分のリーダーは「クレスト：神変・悪曜開眼」をもつ。\n【元素爆発：奥義・夢想真説】コスト：元素エネルギー_4\n相手の場のフォロワーすべてに雷元素2ダメージ。このフォロワーは【元素攻撃：雷】をもち、このターン終了時まで【攻撃時】自分の元素エネルギーを2追加する。\n【クレスト：神変・悪曜開眼】カウントダウン_2。自分のフォロワーが攻撃したとき、攻撃対象に雷元素1ダメージ。",
    "elementalSkill": {
      "name": "神変・悪曜開眼",
      "ppCost": 2,
      "effects": []
    },
    "elementalBurst": {
      "name": "奥義・夢想真説",
      "energyCost": 4,
      "effects": []
    },
    "type": "follower",
    "rarity": "legendary",
    "traits": [
      "神"
    ],
    "implementationStatus": "data_only"
  },
  {
    "id": "C128",
    "name": "草神・ナヒーダ",
    "element": "dendro",
    "cost": 3,
    "attack": 2,
    "health": 2,
    "region": [
      "スメール"
    ],
    "description": "【ファンファーレ】相手の場のフォロワー1体の能力を失わせる。自分のデッキから1枚引く。\n【元素スキル：所聞遍計】コスト：PP2\n相手の場のフォロワーすべてに草元素1ダメージ。自分のリーダーは「クレスト：所聞遍計」をもつ。\n【元素爆発：心景幻成】コスト：元素エネルギー_3\n自分のリーダーは「クレスト：心景幻成」をもつ。\n【所聞遍計】カウントダウン_2。相手の場で元素反応が起きたとき、相手の場のフォロワーすべてに草元素1ダメージ（1ターンに1回）。\n【心景幻成】カウントダウン_2。自分のデッキの元素に応じて、炎：所聞遍計のダメージ+1、水：両クレストのカウントダウン+1、雷：所聞遍計の発動上限+1。",
    "elementalSkill": {
      "name": "所聞遍計",
      "ppCost": 2,
      "effects": []
    },
    "elementalBurst": {
      "name": "心景幻成",
      "energyCost": 3,
      "effects": []
    },
    "type": "follower",
    "rarity": "legendary",
    "traits": [
      "神"
    ],
    "implementationStatus": "data_only"
  },
  {
    "id": "C129",
    "name": "水神・フリーナ",
    "element": "hydro",
    "cost": 4,
    "attack": 3,
    "health": 3,
    "region": [
      "フォンテーヌ"
    ],
    "description": "【ラストワード】ラストワードを持たない「水神・フリーナ」1体を自分の場に出す。それはタイプ：神を失う。\n【元素スキル：サロン・ソリティア】コスト：PP1【モード選択】\nウーシア：自分のリーダーに1ダメージ。「ジェントルマン・アッシャー」「シュヴァルマラン婦人」「クラバレッタさん」からランダムに1体を自分の場に出す。\nプネウマ：自分のリーダーは「クレスト：サロン・ソリティア」をもつ。\n【元素爆発：万民のカルナバル】コスト：元素エネルギー_3\n自分のリーダーは「クレスト：万民のカルナバル」をもつ。\n【クレスト：サロン・ソリティア】カウントダウン_2。自分のターン終了時、自分のフォロワーすべてとリーダーを1回復。\n【クレスト：万民のカルナバル】カウントダウン_2。自分のリーダーがダメージを受けるか回復するたび、自分の場のフォロワーすべてを+1/+0する。発動回数上限なし。",
    "elementalSkill": {
      "name": "サロン・ソリティア",
      "ppCost": 1,
      "effects": []
    },
    "elementalBurst": {
      "name": "万民のカルナバル",
      "energyCost": 3,
      "effects": []
    },
    "type": "follower",
    "rarity": "legendary",
    "traits": [
      "神"
    ],
    "implementationStatus": "data_only"
  },
  {
    "id": "C130",
    "name": "炎神・マーヴィカ",
    "element": "pyro",
    "cost": 7,
    "attack": 5,
    "health": 5,
    "region": [
      "ナタ"
    ],
    "traits": [
      "神",
      "懸木の民"
    ],
    "description": "【ファンファーレ】このバトル中に破壊された自分の「地域：ナタ」のフォロワーからランダムに1体を自分の場に出す。\n【元素スキル：名を称える刻】コスト：PP2\nこのフォロワーを+2/+0する。このターン終了時まで【突進】【元素攻撃：炎】をもつ。自分のリーダーは「クレスト：名を称える刻」をもつ。\n【元素爆発：天を焦がす命の太陽】コスト：墓場_10\n相手の場のフォロワーすべてに炎元素4ダメージ。このターン終了時までこのフォロワーを+3/+0し、【疾走】【元素攻撃：炎】をもつ。\n【クレスト：名を称える刻】カウントダウン_2。自分のターン終了時、ランダムな相手フォロワー1体に炎元素3ダメージ。",
    "elementalSkill": {
      "name": "名を称える刻",
      "ppCost": 2,
      "effects": []
    },
    "elementalBurst": {
      "name": "天を焦がす命の太陽",
      "energyCost": 0,
      "effects": []
    },
    "type": "follower",
    "rarity": "legendary",
    "implementationStatus": "data_only"
  }
]
