# 過去データ読み込み用 JSONフォーマット仕様

アプリの **「履歴・保存」タブ →「JSON読込」** から読み込めるJSONの形式です。
[sample-import.json](./sample-import.json) をコピーして編集するか、アプリ内の **「JSON雛形DL」** ボタンからダウンロードしてご利用ください。

## 最小構成の例（そのまま使えます）

```json
[
  {
    "date": "2026-11-15",
    "machine": "umineko2",
    "games": 4200,
    "memo": "店舗やメモ（省略可）",
    "counts": {
      "artHighSuccess": 5,
      "artHighFail": 1,
      "artLowSuccess": 2,
      "czFallSuccess": 3,
      "czFallFail": 0,
      "bigSuccess": 20,
      "bigFail": 2
    }
  }
]
```

## 各項目の意味

| キー | 必須 | 説明・指定値 |
| :--- | :---: | :--- |
| `date` | ◯ | 日付（`"YYYY-MM-DD"` 形式、例：`"2026-11-15"`） |
| `machine` | ◯ | `"umineko2"` または `"higurashi2"`（※`"うみねこ2"` / `"ひぐらし祭2"` 等でも自動認識します） |
| `games` | 任意 | 総回転数（整数、不明なら省略または `null`） |
| `memo` | 任意 | メモ文字列 |
| `counts.artHighSuccess` | 任意 | ① ART突入（難易度高）成功回数（省略時は `0`） |
| `counts.artHighFail` | 任意 | ① ART突入（難易度高）ミス回数（-50枚/回） |
| `counts.artLowSuccess` | 任意 | ② ART突入（難易度低）50G獲得回数（ビタ精度計算外） |
| `counts.czFallSuccess` | 任意 | ③ CZ転落 成功回数 |
| `counts.czFallFail` | 任意 | ③ CZ転落 ミス回数 |
| `counts.bigSuccess` | 任意 | ④ BIG中ビタ 成功回数 |
| `counts.bigFail` | 任意 | ④ BIG中ビタ ミス回数（-10枚/回） |

* `id` や `createdAt` は省略すると読み込み時に自動で採番されます。
* もしお手元のメモ（テキストや表計算）がある場合は、そのままChatGPTや私に貼り付けて「このJSONフォーマットに変換して」と頼めば一括変換できます。
