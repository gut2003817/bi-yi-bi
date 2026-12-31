# 網頁版和試算表版

[回到主要說明](../README.md)

網頁讀不到手機的通知，所以要自己記、貼上通知，或把載具發票帶進來。想自動收通知，請用 iPhone App，或照下面接上 Google 試算表。

| 帳本 | 花費 | 帳本，深色 |
|---|---|---|
| ![網頁帳本](mobile-light-wait.png) | ![網頁花費](mobile-light-spend.png) | ![深色帳本](mobile-dark-wait.png) |

截圖是示範帳本，店家和金額是虛構的。

## 怎麼用

用本機伺服器打開 `dist/`（例如 `npx serve dist`）。一進去就是空的「我的帳本」，直接記。想先看看，按右上角「看示範」，兩本不會混在一起。

資料存在瀏覽器裡。放在 Claude artifact 上、而且有 `db` 和 `user` 能力時，會同步到你自己的私人雲端。畫面最下面一直寫著現在存在哪。

## 想讓通知自動進來

這一步可以不做，需要：

- **iOS 27**，要用捷徑的「收到通知」自動化。
- iOS 17 以上可以改用「交易」自動化，但只抓得到 Apple Pay 感應付款，而且[有人在 Apple 開發者論壇回報逾時](https://developer.apple.com/forums/thread/765516)。
- 一個 Google 帳號。

「更多」裡的「接上手機」有完整步驟和複製按鈕。摘要如下：

1. 開一份空白 Google 試算表，進 Apps Script，貼上 `dist/setup/Code.txt` 和 `dist/setup/Index.txt`。
2. 執行 `setup`，記下金鑰。
3. 部署兩次網頁應用程式，執行身分都選「我」。收通知的開放「所有人」，看帳本的選「只有我自己」。
4. 在捷徑新增自動化，把通知用 POST 送到收通知的網址。

試算表和網頁的「我的帳本」是兩本，不會互相同步。以後更新程式，兩個部署都要改成新版本。0.1 版的試算表可以直接換新程式：前 15 欄沒有變，分帳放在原本的「內部」欄，預算和規則第一次使用時才會多一張「設定」工作表。

## 安全與隱私

網頁版：

- 帳目只在瀏覽器裡計算。有雲端時，存在 `data/users/<你的編號>/` 底下，其他打開頁面的人讀不到。
- 不會要求卡號或密碼。通知原文、店名、帳單說明裡九碼以上的數字，存之前就只留末四碼。備註可能寫電話，所以只遮 13 碼以上的。
- 帳單內容只在頁面裡比對，按下補進的那幾筆才會存。
- 「清除全部」會刪掉本機和雲端的帳，雲端只留一個清除時間，讓其他裝置知道要一起清。

試算表版：

- 公開網址只能新增通知，回應只有成功與否，不含帳目。每次都要帶金鑰。
- 看帳本時會檢查登入的人是不是試算表主人。
- 驗證碼、失敗交易、廣告、LINE 聊天不寫進帳本，只留時間、來源和略過原因，不留內文。
- 待確認時會留通知原文方便核對，九碼以上的數字只留末四碼。確認或略過後就清掉。**但 Google 試算表的版本紀錄可能還看得到舊內容。**
- 寫進試算表的文字都加單引號，避免店名變成公式。
- 金鑰外流：執行 `resetKey`，舊的立刻失效。拿到金鑰的人可以灌假通知，但讀不到帳本。待確認滿 500 筆就停收，這段時間真的付款也不會記到。
- 沒有金鑰的人仍可以一直打這個網址，消耗你的 Apps Script 每日額度。這點沒有防護。

## 測試

`python3 test/e2e.py` 用 Chrome 走主要流程並截圖，189 項，另外需要 Python 的 Playwright 和 Chrome，不在 CI 裡。其中 72 項是版面檢查：三種寬度、深淺色、十二個畫面，看有沒有水平捲動、按鈕夠不夠高、字夠不夠大。

兩台裝置合併的測試，會隨機產生 300 輪、每輪 4 台裝置的操作，用不同順序和分組合併，結果都要一樣。

速度在兩核心的測試機上量，Chrome 手機尺寸、3,300 筆虛構帳目（其中 300 筆待確認），只量一次：花費頁 18 ms，固定扣款頁 26 ms，記一筆 86 ms，確認一筆 199 ms。存檔大小約 94 萬字。

## 已知限制

- **沒有在真的 Google 環境和 Claude 私人雲端上跑過。** 都是用模擬的測。
- 沒有雲端時，清掉瀏覽器資料帳就沒了，要自己匯出備份。
- 兩台裝置同時改同一筆的不同欄位會都留下，改同一欄位時留較晚的。分帳名單算一個欄位。
- 兩台裝置離線時貼上同一則有寫時間的通知，合併後只留較晚貼的那份，先前按過的確認要重按。
- 手機沒網路、捷徑沒觸發或 Google 出錯時，那則通知不會補送，要手動補。
- 試算表前 15 欄的標題和順序不能動，自己的欄位加在最右邊。手動新增請用頁面，直接在試算表打的列沒有編號，不會顯示。

## 還沒對照官方文件的部分

後來補查到兩點：
- 有人已用捷徑的「取得 URL 內容」呼叫 Apps Script 網頁應用程式寫入試算表（[範例](https://gist.github.com/supermamon/5080a599f3719541cb48b3c3ab4e1502)）。POST 的回應一定會轉址，呼叫端要能跟著轉（[討論](https://groups.google.com/g/google-apps-script-community/c/WALz_3rw7u4)）。
- 「執行身分：我、所有人」的部署，`getActiveUser` 只認得出主人，其他人是空的（[第三方整理](https://sites.google.com/view/appsscripts/web-apps/getactiveuser-vs-geteffectiveuser)），和這裡的權限檢查一致。

其餘沒有讀到官方內文，也沒有在真的 Google 環境跑過。以下是依一般了解寫的，部署前請自己核對：

| 假設 | 程式怎麼應對 | 該看的文件 |
|---|---|---|
| V8 支援 `\p{}`、lookbehind、`matchAll` | 沒有替代寫法，不支援的話程式存檔或執行時會報錯 | Apps Script 的 V8 執行環境說明 |
| `doPost` 執行完才回 302，捷徑會跟著轉址 | 寫入在回應之前就完成 | Apps Script 的 Content Service 說明 |
| 同一專案可以有兩個不同權限的部署 | 權限設錯時，`isOwner` 仍會擋下別人 | [網頁應用程式設定](https://developers.google.com/apps-script/manifest/web-app-api-executable) |
| 別人開公開網址時 `getActiveUser` 是空的或不是主人 | 讀不到身分就拒絕，不會放行 | [Session](https://developers.google.com/apps-script/reference/base/session) |
| `google.script.run` 不能傳回日期物件 | 只傳數字、文字、布林、陣列和一般物件 | [google.script.run](https://developers.google.com/apps-script/guides/html/reference/run) |
| 文字會被自動轉成公式、日期或數字，單引號可以避免 | 所有文字都加單引號 | [Range](https://developers.google.com/apps-script/class_range) |
| 屬性每個值有大小上限 | 略過紀錄只留 30 則，帳目不放在屬性裡 | [配額](https://developers.google.com/apps-script/guides/services/quotas) |
