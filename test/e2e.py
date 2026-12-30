"""在真的 Chrome 裡走一遍主要流程，並把截圖存到 docs/。執行：python3 test/e2e.py
Google 端和 Claude 雲端都是頁面內的替身（test/fake-cloud.js），沒有連到真的服務。"""
import functools, http.server, json, pathlib, re, tempfile, threading
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT / 'dist')))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_port}/index.html'
done = []
def ok(name, cond):
    assert cond, name
    done.append(name)
SHEET = """window.google={script:{run:{withSuccessHandler(f){this.f=f;return this},withFailureHandler(f){this.g=f;return this},
api(op,a){const f=this.f,g=this.g;setTimeout(()=>{if(window.__down)return g(new Error('Error: 找不到「帳本」工作表'));
window.S=window.S||ingest(empty(),{app:'甲銀行',title:'消費通知',body:'消費 NT$60，商店:<img src=x onerror=alert(1)>'},Date.now()).state;
if(op==='load')return f(structuredClone(S));const r=apply(S,op,a,Date.now());if(r.error)return f({error:r.error});S=r.state;const {state,...info}=r;f(structuredClone({...S,info}))},30)}}}}"""
FAKE = re.sub(r'^export ', '', (ROOT / 'test/fake-cloud.js').read_text(), flags=re.M)
# 第二台裝置用彈出視窗模擬：共用開啟者的假雲端，但本機儲存各自獨立
def cloud(view='{}', other=False):
    own = "const m={};Object.defineProperty(window,'localStorage',{value:{getItem:k=>k in m?m[k]:null,setItem:(k,v)=>{m[k]=String(v)},removeItem:k=>{delete m[k]}}});" if other else ''
    return '{' + own + FAKE + f"window.__cloud=(window.opener&&window.opener.__cloud)||fakeCloud({{lag:5}});window.claude=window.__cloud.view({view});}}"

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    errors = []
    def watch(g):
        g.on('pageerror', lambda e: errors.append(str(e)))
        g.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'ERR_FAILED' not in m.text else None)
        g.on('dialog', lambda d: (errors.append('不該用瀏覽器對話框'), d.dismiss()))
    def context(w, h, scheme):
        c = b.new_context(viewport={'width': w, 'height': h}, color_scheme=scheme, timezone_id='Asia/Taipei', locale='zh-TW', has_touch=w < 500)
        c.grant_permissions(['clipboard-read', 'clipboard-write'])
        c.route('**/*', lambda r: r.continue_() if '127.0.0.1' in r.request.url else r.abort())
        return c
    def page(w=1200, h=900, scheme='light', init=None):
        c = context(w, h, scheme); g = c.new_page(); watch(g)
        if init: g.add_init_script(init)
        g.goto(URL); g.wait_for_selector('main > *'); g.wait_for_timeout(120)
        return g
    n = lambda g: int(g.inner_text('#badge') or 0)
    st = lambda g: g.evaluate("JSON.parse(localStorage.getItem('beep-book'))")
    live = lambda s: [r for r in s['rows'] if r['status'] != 'dropped']
    clip = lambda g: g.evaluate('navigator.clipboard.readText()')
    tab = lambda g, t: (g.click(f'nav [data-tab={t}]'), g.wait_for_timeout(60))
    def sub(g, t): tab(g, 'more'); g.click(f'main [data-go={t}]'); g.wait_for_timeout(60)
    # 自己記一筆：按加號，猜不到分類就用第三個參數選
    def quick(g, a, m, cat=''):
        g.click('#plus'); g.fill('#qa', str(a)); g.fill('#qm', m)
        if cat or g.locator('#qcat [aria-pressed=true]').count() == 0: g.click(f'#qcat [data-qcat="{cat or "其他"}"]')
        g.press('#qm', 'Enter'); g.wait_for_timeout(90)
    def paste(g, text): g.click('#plus'); g.click('#swap'); g.fill('#qp', text); g.click('#go'); g.wait_for_timeout(120)
    def notice(g, a, m, app='示範銀行'): g.evaluate("([a,m,app])=>{const o=normalize(JSON.parse(localStorage.getItem('beep-book')||'{}')),t=JSON.stringify(stamp(o,apply(o,'ingest',{msg:{app,title:'消費通知',body:`末四碼1234消費 ${a} 元，商店:${m}`,at:Date.now()}},Date.now()).state,Date.now()));localStorage.setItem('beep-book',t);dispatchEvent(new StorageEvent('storage',{key:'beep-book',newValue:t}))}", [a, m, app]); g.wait_for_timeout(90)
    tile = lambda g, m: g.locator('.todo', has_text=m)

    # 我的帳本：打開就能用
    g = page(390, 844)
    ok('一打開是空的「我的帳本」，不是示範', g.get_attribute('#modes [data-mode=mine]', 'aria-pressed') == 'true' and '讓小嗶幫你記' in g.inner_text('main') and '虛構' not in g.inner_text('body') and g.is_hidden('#sheet'))
    g.click('#plus'); g.fill('#qa', '1,085'); g.fill('#qm', '路易莎咖啡'); ok('打店名時分類就先選好，有說原因', g.get_attribute('#qcat [data-qcat="咖啡飲料"]', 'aria-pressed') == 'true' and '內建規則：店名有「路易莎」' in g.inner_text('#qwhy'))
    g.press('#qm', 'Enter'); g.wait_for_timeout(90); r = st(g)['rows'][0]
    ok('自己打的直接記下來，不用再確認一次', n(g) == 0 and r['status'] == 'done' and r['amount'] == 1085 and r['cat'] == '咖啡飲料' and '$1,085' in g.inner_text('.ent'))
    g.click('#toast button'); g.wait_for_timeout(100); ok('剛記的可以馬上不要，習慣也退回', live(st(g)) == [] and st(g)['learned'] == {})
    g.click('#plus'); g.click('#go'); ok('沒填金額會說', '先填金額' in g.inner_text('#qe')); g.fill('#qa', '50'); g.fill('#qm', '沒見過的店'); g.click('#go'); ok('猜不到分類會請你選', '選一個分類' in g.inner_text('#qe')); g.click('[data-closeadd]')
    # 通知進來
    notice(g, 85, '天鑫門市')
    ok('通知一到就在下方待記錄，當天也有灰色的一筆', n(g) == 1 and '1 筆待記錄' in g.inner_text('#sheet') and '待記錄' in g.inner_text('.ent.gray') and g.inner_text('.ent.gray > b') == '$85')
    ok('待記錄不算進花費', '0' == g.inner_text('.cards b >> nth=0'))
    ok('金額在左邊', g.evaluate("(()=>{const e=document.querySelector('.ent.gray'),a=e.children[0].getBoundingClientRect(),b=e.children[1].getBoundingClientRect();return a.right<=b.left})()"))
    tile(g, '天鑫門市').locator('[data-rec]').click(); ok('沒分類時按記錄，會請你先選', '先選分類' in g.inner_text('#toast') and n(g) == 1)
    g.select_option('[data-pick1]', '餐飲'); g.wait_for_timeout(60); tile(g, '天鑫門市').locator('[data-rec]').click(); g.wait_for_timeout(90)
    ok('選好按記錄就進帳本，視窗收掉', n(g) == 0 and g.is_hidden('#sheet') and g.locator('.ent.gray').count() == 0 and '餐飲' in g.inner_text('.ent'))
    notice(g, 77, '備註測試店'); g.fill('[data-memo]', '跟小美吃'); g.select_option('[data-pick1]', '餐飲'); g.wait_for_timeout(60)
    ok('備註直接在待記錄寫，換分類也不會不見', g.input_value('[data-memo]') == '跟小美吃'); g.screenshot(path='/tmp/memo.png'); g.click('[data-rec]'); g.wait_for_timeout(90); ok('按記錄，備註一起記下來', any(r['note'] == '跟小美吃' and r['status'] == 'done' for r in st(g)['rows'])); g.click('#toast button'); g.wait_for_timeout(90); g.click('[data-skip]'); g.wait_for_timeout(90)
    notice(g, 90, '天鑫門市'); ok('下次同一家自動填上次的分類', g.input_value('[data-pick1]') == '餐飲' and '你上次這樣歸' in g.inner_text('.todo'))
    g.reload(); g.wait_for_timeout(150); ok('沒處理的一直都在', n(g) == 1)
    g.click('[data-skip]'); g.wait_for_timeout(90); ok('按略過才會消失', n(g) == 0 and '$90' not in g.inner_text('main')); g.click('#toast button'); g.wait_for_timeout(90); ok('略過可以復原', n(g) == 1)
    ok('視窗可以收起來再打開', [(g.click('.grab'), g.wait_for_timeout(300), g.get_attribute('#sheet', 'data-size'))[-1] for _ in range(3)] == ['full', 'peek', 'half'])
    b0 = g.locator('.grab').bounding_box(); g.mouse.move(200, b0['y'] + 30); g.mouse.down(); g.mouse.move(200, b0['y'] + 160, steps=4); g.mouse.up(); g.wait_for_timeout(300); ok('往下拖就收起來', g.get_attribute('#sheet', 'data-size') == 'peek'); g.click('.grab'); g.wait_for_timeout(300)
    # 貼上
    md = g.evaluate("(()=>{const p=tw(Date.now()-864e5);return p.m+'/'+p.d})()")
    paste(g, f'{md} 12:10 玉山銀行 末四碼1234消費 120 元，商店:阿義小館\n您的驗證碼為 482913，請勿告訴別人\n{md} 18:30 LINE Pay 付款 NT$ 55 付款完成。商店名稱: 路易莎咖啡\n卡號 4311-9522-1234-5678，消費 300 元，商店:小日子'); s = st(g); raw = json.dumps(s)
    ok('一次貼四則：三筆進來，驗證碼略過並說明', n(g) == 4 and '讀到 3 筆' in g.inner_text('#toast') and '驗證碼' in g.inner_text('#toast'))
    ok('卡號和驗證碼都沒有存下來', '9522' not in raw and '482913' not in raw and '5678' in raw)
    # 改、復原
    tile(g, '阿義小館').locator('.what').click(); ok('打開不會自己跳出鍵盤', g.evaluate("document.activeElement.id") == 'dlg'); g.fill('#dn', '寫到一半'); before = n(g)
    notice(g, 9, '背景進來的'); ok('背景有新通知時，正在打的字還在', g.input_value('#dn') == '寫到一半' and n(g) == before + 1); before += 1
    g.evaluate("for (const o of [{isComposing:true},{keyCode:229}]) document.querySelector('#dn').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,...o}))")
    ok('選字的 Enter 不送出', n(g) == before)
    g.fill('#da', '0'); g.press('#da', 'Enter'); ok('金額 0 擋下', '大於 0' in g.inner_text('dialog [data-err]'))
    g.fill('#da', '３５'); g.fill('#dm', '沒見過的店'); g.click('dialog [data-cat="學習"]'); g.fill('#dd', '2026-01-05T08:30'); g.press('#dn', 'Enter'); g.wait_for_timeout(80)
    s = st(g); x = [r for r in s['rows'] if r['merchant'] == '沒見過的店'][0]
    ok('改分類、金額、日期後送出，習慣記住，原文刪掉', x['amount'] == 35 and x['cat'] == '學習' and x['note'] == '寫到一半' and x['raw'] == '' and s['learned'].get('沒見過的店') == {'學習': 1} and g.evaluate('stampOf(%d)' % x['at']) == '2026-01-05 08:30')
    g.click('#toast button'); g.wait_for_timeout(80); ok('復原連習慣一起退回', n(g) == before and '沒見過的店' not in st(g)['learned'])
    while n(g):
        if not g.input_value('[data-pick1] >> nth=0'): g.select_option('[data-pick1] >> nth=0', '餐飲')
        g.click('[data-rec] >> nth=0'); g.wait_for_timeout(60)
    ok('全部記完，視窗就不見', g.is_hidden('#sheet'))
    # 日曆
    g.click(f'[data-day8="{g.evaluate("dayOf(Date.now()-864e5)")}"]'); g.wait_for_timeout(60); ok('點昨天看昨天的帳', '阿義小館' in g.inner_text('main') and '天鑫' not in g.inner_text('main')) if g.evaluate("tw(Date.now()).dow") else None
    g.click('[data-monthly="1"]'); g.wait_for_timeout(60); ok('可以看整個月', g.locator('[data-day8]').count() >= 28); g.click('[data-monthly=""]')
    g.click('[data-step="-1"]'); g.wait_for_timeout(60); k = g.get_attribute('[data-day8][aria-pressed=true]', 'data-day8'); quick(g, 33, '補記的店', '餐飲'); ok('停在哪一天，就補記在那一天', [g.evaluate('dayOf(%d)' % r['at']) for r in st(g)['rows'] if r['merchant'] == '補記的店'] == [k])
    # 分帳
    quick(g, 1000, '慶生火鍋'); g.locator('.ent', has_text='慶生火鍋').click(); g.click('dialog [data-n="1"]'); g.click('dialog [data-n="1"]')
    ok('三人分，零頭算自己', '每人 333，我出 334' in g.inner_text('[data-split]'))
    g.fill('#who0', '小安'); g.fill('#who1', '阿哲'); g.click('dialog [data-ok]'); g.wait_for_timeout(60); g.click('[data-find]')
    ok('算得出別人欠我多少', '別人還欠你 $666' in g.inner_text('main'))
    g.click('.owe summary >> nth=0'); g.click('[data-back] >> nth=0'); g.wait_for_timeout(60); ok('按還了就扣掉', '別人還欠你 $333' in g.inner_text('main'))
    # 規則、預算
    sub(g, 'rules'); g.fill('#word', '火鍋'); g.select_option('#wcat', '娛樂訂閱'); g.click('[data-rule]'); g.wait_for_timeout(80)
    ok('加規則會讓衝突的舊習慣讓位', '1 家店的舊習慣改照這條' in g.inner_text('#toast') and '店名有「火鍋」' in g.inner_text('main'))
    g.fill('#probe', '巷口火鍋'); ok('試店名會說是哪條規則', '會先選「娛樂訂閱」' in g.inner_text('#probed') and '你的規則' in g.inner_text('#probed'))
    with g.expect_download() as d: g.click('[data-outrules]')
    rules = json.loads(pathlib.Path(d.value.path()).read_text()); ok('匯出規則不含帳目', rules['rules'] == {'火鍋': '娛樂訂閱'} and 'rows' not in rules)
    g.click('[data-unrule]'); g.wait_for_timeout(60); ok('刪得掉規則', g.locator('[data-unrule]').count() == 0)
    g.click('main [data-pick=rules]'); g.fill('#paste-in', json.dumps(rules)); g.click('[data-load]'); g.wait_for_timeout(60); ok('匯得回來', st(g)['rules'] == {'火鍋': '娛樂訂閱'})
    tab(g, 'spend'); g.click('[data-budget]'); g.fill('#b0', '500'); g.click('[data-setb]'); g.wait_for_timeout(80)
    ok('設預算後看得到剩多少', '每月預算' in g.inner_text('main') and '預算 500' in g.inner_text('main'))
    ok('資料不足時不下結論，說明原因', '上個月' in g.inner_text('.says') and '主要是' not in g.inner_text('.says'))
    # 備份、清除
    sub(g, 'data'); ok('如實說只存在這台裝置', '沒有同步到雲端' in g.inner_text('main'))
    with g.expect_download() as d: g.click('[data-backup]')
    backup = pathlib.Path(d.value.path()).read_text(); had = len(live(st(g)))
    g.click('[data-wipe]'); ok('清除要再確認一次', len(live(st(g))) == had and '不能復原' in g.inner_text('#dlg'))
    g.click('dialog [data-close]'); ok('按先不要就沒事', len(live(st(g))) == had)
    g.click('[data-wipe]'); g.click('[data-wiped]'); g.wait_for_timeout(80); ok('清掉了', st(g)['rows'] == [] and st(g)['rules'] == {})
    sub(g, 'data'); g.click('main [data-pick=backup]'); g.fill('#paste-in', '亂打'); g.click('[data-load]'); ok('壞備份擋下', '讀不懂' in g.inner_text('#perr'))
    g.fill('#paste-in', backup); g.click('[data-load]'); g.wait_for_timeout(80); g.reload(); g.wait_for_timeout(100); ok('清除後還能從備份還原，重新整理也在', len(live(st(g))) == had and st(g)['rules'] == {'火鍋': '娛樂訂閱'})

    # 另一個分頁
    c = context(390, 844, 'light'); a1, a2 = c.new_page(), c.new_page(); watch(a1); watch(a2)
    for x in (a1, a2): x.goto(URL); x.wait_for_timeout(100)
    quick(a1, 10, '甲店'); quick(a2, 20, '乙店'); a1.wait_for_timeout(100); ok('兩個分頁都記，不會互相蓋掉', len(live(st(a2))) == 2 and len(st(a1)['rows']) == 2)

    # 示範
    g = page(); quick(g, 77, '我的真帳'); mine = st(g)['rows']; g.click('#modes [data-mode=demo]'); g.wait_for_timeout(200)
    ok('示範有明顯標示，三筆待確認', '虛構' in g.inner_text('#demo') and n(g) == 3 and 'LINE和示範銀行' in g.inner_text('#sheet'))
    g.click('[data-rec] >> nth=0'); g.wait_for_timeout(60); ok('在示範裡怎麼按都不動到真帳', st(g)['rows'] == mine)
    g.click('[data-mode=mine] >> nth=0'); g.click('[data-mode=demo] >> nth=0'); g.wait_for_timeout(100)
    tab(g, 'spend'); ok('有和上月比較的結論', re.search(r'總共(比上月|花的和)', g.inner_text('.says')))
    g.focus('#days'); g.keyboard.press('Home'); t1 = g.inner_text('#dayout'); g.keyboard.press('ArrowRight'); ok('每日圖表可用鍵盤看', '/1' in t1 and '/2' in g.inner_text('#dayout') and g.get_attribute('#days', 'aria-valuenow') == '2')
    box = g.locator('#days').bounding_box(); g.mouse.move(box['x'] + 3, box['y'] + 50); ok('滑過去看得到當天', '/1' in g.inner_text('#dayout'))
    total = g.inner_text('.amt'); g.focus('[data-m="-1"]'); g.keyboard.press('Enter'); ok('換月後數字變了，焦點還在按鈕上', g.inner_text('.amt') != total and g.evaluate("document.activeElement.dataset.m") == '-1')
    g.click('[data-m="1"]'); ok('不能翻到未來', g.is_disabled('[data-m="1"]')); g.click('[data-cats="餐飲"]'); ok('點分類看明細', '餐飲 ×' in g.inner_text('.filters'))
    g.click('main [data-copy]'); g.wait_for_timeout(60); ok('複製帳本', clip(g).startswith('時間\t類型'))
    with g.expect_download() as d: g.click('[data-csv]')
    ok('存成 CSV', pathlib.Path(d.value.path()).read_bytes().startswith('\ufeff時間,類型'.encode()))
    tab(g, 'fixed'); t = g.inner_text('main'); ok('固定扣款抓得到訂閱、漲價、一年加總，抓不到咖啡', 'Netflix' in t and 'Spotify 漲價了' in t and '一年約' in t and '路易莎' not in t)
    g.click('.fix summary >> nth=1'); g.click('[data-not]:visible'); g.wait_for_timeout(60); ok('可以說這不是', 'iCloud' not in g.inner_text('main'))
    # 對帳
    sub(g, 'bill'); g.click('[data-sample]'); g.wait_for_timeout(100); t = g.inner_text('.result')
    ok('對帳分出三種', '帳單有，我沒記' in t and '蝦皮購物' in t and '金額不同' in t and '帳單 $2,040' in t and '我記了，帳單沒有' in t)
    was = n(g); k = int(g.inner_text('.result h2 small >> nth=0')); g.click('[data-fillin]'); g.wait_for_timeout(100); ok('一鍵補進待確認', n(g) == was + k)
    ok('補完就對得上', '帳單有，我沒記' not in g.inner_text('.result')); g.click('[data-fix]'); g.wait_for_timeout(80); ok('改成帳單金額後要再確認', n(g) == was + k + 1)
    g.click('.cols summary'); g.select_option('#col-amount', '2'); g.wait_for_timeout(80); ok('欄位可以自己對應，改了立刻重算', g.input_value('#col-amount') == '2')
    big5 = pathlib.Path(tempfile.mkdtemp()) / 'b.csv'; big5.write_bytes('消費日,說明,金額\n2026/12/01,統一超商,85\n'.encode('big5'))
    g.click('[data-clearbill]')
    with g.expect_file_chooser() as f: g.click('main [data-pick=bill]')
    f.value.set_files(str(big5)); g.wait_for_timeout(150); ok('Big5 編碼的銀行 CSV 讀得到', '統一超商' in g.input_value('#bill') and '讀到 1 筆' in g.inner_text('main'))
    sub(g, 'phone'); g.fill('#try', '消費金額：350元，商店：路易莎咖啡'); ok('試讀通知', '350' in g.inner_text('#tryout') and '路易莎' in g.inner_text('#tryout'))
    g.click('[data-boxtext]'); g.wait_for_timeout(60); ok('複製收件匣格式', clip(g).startswith('@@嗶｜'))
    g.click('.opt summary >> nth=0'); g.click('[data-get=Code]'); g.wait_for_timeout(250); ok('複製後端程式', 'function doPost' in clip(g))
    sub(g, 'data'); g.click('[data-tint=green]'); ok('輔色可以換，換了會記得', g.evaluate('document.documentElement.dataset.tint') == 'green' and 'green' in g.evaluate("localStorage.getItem('beep-pref')")); g.click('main [data-tint=""]')
    g.click('#demo [data-mode=mine]'); tab(g, 'wait'); ok('回到我的帳本，真帳還在', '我的真帳' in g.inner_text('main'))

    # 載具發票、收件匣、整批整理
    g = page(390, 844); quick(g, 159, '麥當勞-公館店')
    D = g.evaluate("[1,2,3].map(n=>dayOf(Date.now()-n*864e5).replace(/-/g,''))"); today = g.evaluate("dayOf(Date.now()).replace(/-/g,'')")
    M = lambda i, d, n, a, *it: f'M|手機條碼|/ABC+123|{d}|22555003|{n}|AB1000000{i}|{a}|開立|\n' + ''.join(f'D|AB1000000{i}|{v}|{k}|\n' for k, v in it)
    inv = M(0, today, '和德昌股份有限公司', 159, ('大麥克套餐', 159)) + M(1, D[0], '統一超商股份有限公司', 80, ('中熱拿鐵', 55), ('御飯糰', 25)) + M(2, D[1], '統一超商股份有限公司', 45, ('鮮奶茶', 45)) + M(3, D[2], '統一超商股份有限公司', 39, ('三明治', 39)) + M(4, D[0], '全聯實業股份有限公司', 97, ('鮮乳', 97)) + M(5, D[1], '全聯實業股份有限公司', 65, ('雞蛋', 65)) + M(6, D[2], '山丘選品有限公司', 480, ('木製托盤', 480))
    f0 = pathlib.Path(tempfile.mkdtemp()) / 'inv.csv'; f0.write_text(inv, encoding='utf-8')
    sub(g, 'import')
    with g.expect_file_chooser() as f: g.click('main [data-pick=bring]')
    f.value.set_files(str(f0)); g.wait_for_timeout(200)
    ok('選發票檔：配到一張、新的六張，自動切到依店家', '6 張新的' in g.inner_text('#toast') and '1 張配到已經記過的' in g.inner_text('#toast') and n(g) == 6 and g.locator('.grp').count() == 3)
    raw = json.dumps(st(g)); ok('載具號碼和統編沒有存下來', 'ABC+123' not in raw and '22555003' not in raw)
    ok('配到的那筆多了品項，沒有變兩筆', [len(r.get('items', [])) for r in st(g)['rows'] if r['merchant'].startswith('麥當勞')] == [1])
    ok('沒看過的店要先選分類才能記', g.locator('.grp', has_text='山丘選品').locator('[data-group]').is_disabled())
    before = g.evaluate("JSON.stringify(JSON.parse(localStorage.getItem('beep-book')).learned)")
    g.click('[data-allgroups]'); g.wait_for_timeout(120); ok('認得的一次記好', n(g) == 1 and '5 筆記好了' in g.inner_text('#toast'))
    g.click('#toast button'); g.wait_for_timeout(250); ok('整批復原，習慣也完全退回', n(g) == 6 and g.evaluate("JSON.stringify(JSON.parse(localStorage.getItem('beep-book')).learned)") == before)
    g.select_option('.grp [data-gcat="山丘選品"]', '購物'); g.wait_for_timeout(60); g.click('[data-group="山丘選品"]'); g.wait_for_timeout(100); ok('選了分類就能記', n(g) == 5)
    g.click('[data-allgroups]'); g.wait_for_timeout(120)
    sub(g, 'import')
    with g.expect_file_chooser() as f: g.click('main [data-pick=bring]')
    f.value.set_files(str(f0)); g.wait_for_timeout(150); ok('同一份再選一次不會多', '這些都帶過了' in g.inner_text('#toast') and n(g) == 0 and len(live(st(g))) == 7)
    tab(g, 'wait'); g.click('[data-find]'); g.fill('#q', '鮮乳'); g.wait_for_timeout(60); ok('用買過的東西找得到，焦點還在', '找到 1 筆，共 $97' in g.inner_text('main') and g.evaluate('document.activeElement.id') == 'q')
    g.fill('#q', ''); g.click('main [data-open] >> nth=0'); ok('明細看得到買了什麼', '買了 1 樣' in g.inner_text('#dlg')); g.click('dialog [data-close]')
    # 店名對不上的，問一句再併
    tab(g, 'wait'); quick(g, 200, '天鑫門市', '餐飲'); g.click('#plus'); g.click('#swap'); ok('貼上時可以改選檔案', g.is_visible('#fromfile')); g.click('[data-closeadd]'); paste(g, M(8, today, '青禾實業有限公司', 200, ('珍珠奶茶', 200)))
    ok('貼上也認得發票，像同一筆的會問', '1 張新的' in g.inner_text('#toast') and n(g) == 1 and '「天鑫門市」$200' in g.inner_text('.todo'))
    g.click('.todo .what'); ok('說得出和哪一筆像', '已經有「' in g.inner_text('.same')); m0 = len(live(st(g)))
    g.click('[data-join]'); g.wait_for_timeout(80); ok('併成一筆', n(g) == 0 and len(live(st(g))) == m0 - 1); g.click('#toast button'); g.wait_for_timeout(120); ok('併錯了可以復原', n(g) == 1)
    box = f'@@嗶｜{D[0][:4]}年{int(D[0][4:6])}月{int(D[0][6:])}日 下午1:05｜LINE\nLINE錢包\nLINE Pay 付款 NT$ 35 付款完成。 商店名稱: 統一超商-天鑫\n@@嗶｜{D[0][:4]}年{int(D[0][4:6])}月{int(D[0][6:])}日 下午1:06｜示範銀行\n消費通知\n您的信用卡末四碼1234消費新臺幣35元，商店:統一超商\n'
    paste(g, box); ok('收件匣讀得到，兩則通知併成一筆', '1 筆新的' in g.inner_text('#toast') and '併好了' in g.inner_text('#toast') and n(g) == 2)
    paste(g, box); ok('收件匣整份重匯不會多', '沒有新的付款' in g.inner_text('#qe') and n(g) == 2)
    g = page(); g.click('#modes [data-mode=demo]'); g.wait_for_timeout(200); tab(g, 'spend'); t = g.inner_text('main')
    ok('示範看得到物價和買了什麼', '你常買的' in t and '92 → 97' in t and '買了什麼' in t)
    sub(g, 'import'); g.click('[data-demoinv]'); g.wait_for_timeout(200); ok('虛構發票可以試', '張新的' in g.inner_text('#toast') and g.locator('.grp').count() > 2)

    g = page(init="Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked')}})")
    quick(g, 5, '甲'); ok('瀏覽器不給存也能用，而且會說', '$5' in g.inner_text('.ent') and '關掉就會不見' in g.inner_text('#where'))

    # 雲端
    g = page(init=cloud('{wait:400,delay:300,cacheFirst:true}')); quick(g, 5, '等雲端時記的'); w = g.evaluate('__cloud.writes.length')
    ok('雲端還沒回應時照樣能記，也不會寫雲端', '$5' in g.inner_text('.ent') and w == 0 and '找雲端' in g.inner_text('#where'))
    g.wait_for_timeout(1900); ok('連上後同步，並說明存在哪', g.evaluate('__cloud.docs.size') == 2 and '私人雲端' in g.inner_text('#where'))
    with g.expect_popup() as pop: g.evaluate("window.open('about:blank')")
    c = g.context; h = pop.value; watch(h); h.add_init_script(cloud(other=True)); h.goto(URL); h.wait_for_timeout(500)
    ok('第二台裝置打開就看得到', '等雲端時記的' in h.inner_text('main'))
    g.click('.ent'); g.click('dialog [data-cat="購物"]'); g.click('dialog [data-ok]'); quick(h, 8, '第二台記的'); g.wait_for_timeout(2200)
    ok('兩台同時改，都留下', len(live(st(g))) == 2 and g.evaluate("JSON.parse(localStorage.getItem('beep-book')).rows.map(r=>r.merchant+r.cat).sort().join()") == h.evaluate("JSON.parse(localStorage.getItem('beep-book')).rows.map(r=>r.merchant+r.cat).sort().join()") and '購物' in h.evaluate("JSON.parse(localStorage.getItem('beep-book')).rows.map(r=>r.cat).join()"))
    w = g.evaluate('__cloud.writes.length'); g.wait_for_timeout(900); ok('沒有變動就不再寫雲端', g.evaluate('__cloud.writes.length') == w and g.evaluate('__cloud.overlap') == 0)
    sub(h, 'data'); h.click('[data-wipe]'); h.click('[data-wiped]'); h.wait_for_timeout(1900); ok('一台清除，雲端和另一台都清掉', st(g)['rows'] == [] and g.evaluate("[...__cloud.docs.keys()].join()") == 'meta')
    g = page(init=cloud('{db:null}')); quick(g, 5, '甲'); ok('雲端拒絕就只存本機，並說清楚', g.inner_text('#where') == '存在這台裝置')
    g = page(init=cloud("{id:null}")); g.wait_for_timeout(100); ok('沒登入也一樣', g.inner_text('#where') == '存在這台裝置')
    g = page(init=cloud()); g.wait_for_timeout(200); g.evaluate("__cloud.fail('quota_exceeded',99)"); quick(g, 5, '甲'); g.wait_for_timeout(1000); ok('雲端滿了會說，本機照存', '滿了' in g.inner_text('#where') and len(st(g)['rows']) == 1)
    # 下載
    g = page(init=cloud("{downloads:{save:async(x)=>{window.__saved=x.filename+(await x.data.text()).length;if(window.__no)throw {code:'declined'}}}}")); quick(g, 5, '甲'); g.click('[data-find]'); g.click('[data-csv]'); g.wait_for_timeout(80)
    ok('Claude 裡用它的下載能力', '.csv' in g.evaluate('window.__saved') and '存好了' in g.inner_text('#toast'))
    g.evaluate('window.__no=true'); g.click('[data-csv]'); g.wait_for_timeout(80); ok('使用者取消也接得住，改給複製', '沒有存檔' in g.inner_text('#toast')); g.click('#toast button'); g.wait_for_timeout(80); ok('改用複製成功', clip(g).startswith('時間,類型'))
    g = page(init=cloud()); quick(g, 5, '甲'); g.click('[data-find]'); g.click('[data-csv]'); g.wait_for_timeout(80); ok('Claude 裡不能下載時，直接給文字', g.input_value('#dump').startswith('時間,類型')); g.keyboard.press('Escape'); ok('Esc 關閉視窗', not g.evaluate("document.querySelector('#dlg').open"))

    # iPhone App 裡：帳本由 App 存，通知由 App 交過來
    PHONE = "window.__sent=[];window.__beepBook=null;window.webkit={messageHandlers:{beep:{postMessage:(m)=>window.__sent.push(m)}}}"
    g = page(390, 844, init=PHONE); ok('App 版一開始就說準備好了，也沒有示範', g.evaluate("__sent.some(m=>m.op==='ready')") and '看示範' not in g.inner_text('body'))
    g.evaluate("window.beepInbox([{id:'1',notice:{app:'LINE',title:'LINE錢包',body:'LINE Pay 付款 NT$ 35 付款完成。 商店名稱: 統一超商-天鑫',at:Date.now()-6e4}},{id:'2',notice:{app:'示範銀行',title:'消費通知',body:'您的信用卡末四碼1234消費新臺幣35元，商店:連加*統一超商-天鑫',at:Date.now()-3e4}},{id:'3',skip:{app:'示範銀行',why:'驗證碼',at:Date.now()}}],{app:'示範銀行',at:Date.now(),said:'統一超商-天鑫 $35'})"); g.wait_for_timeout(100)
    m = g.evaluate("__sent.filter(m=>m.op==='save').pop()"); ok('App 交來的通知進待記錄，存好才說收到', n(g) == 1 and m['took'] == ['1', '2', '3'] and m['wait'] == 1 and '統一超商' in m['text'])
    sub(g, 'phone'); t = g.inner_text('main'); ok('App 版的設定頁只有兩步：加入捷徑、測試', '1　加入捷徑' in t and '2　測試' in t and 'Google' not in t)
    tab(g, 'wait'); ok('日期數字在六邊形正中間', g.evaluate("(()=>{const b=document.querySelector('.week [aria-pressed=true]'),r=document.createRange();r.selectNodeContents(b.firstChild);const a=r.getBoundingClientRect(),c=b.getBoundingClientRect();return Math.abs(a.top+a.bottom-c.top-c.bottom)<2&&Math.abs(a.left+a.right-c.left-c.right)<2})()")); g.locator('.week').screenshot(path='/tmp/week.png'); sub(g, 'phone')
    ok('App 裡的字不能選取，輸入框可以', g.evaluate("getComputedStyle(document.querySelector('main h2')).userSelect==='none' && getComputedStyle(document.querySelector('#try')).userSelect==='text'"))
    g.click('[data-setup]'); ok('按一下就請 App 打開捷徑', g.evaluate("__sent.some(m=>m.op==='setup')")); tab(g, 'wait'); g.evaluate("window.beepSetup('back')"); g.wait_for_timeout(80)
    ok('從捷徑回來，自動帶到測試', '按一下，看看有沒有通' in g.inner_text('main') and 'main' in g.get_attribute('[data-test]', 'class')); g.screenshot(path='/tmp/setup1.png')
    g.click('[data-test]'); ok('測試時等待，不能連按', g.is_disabled('[data-test]') and g.evaluate("__sent.some(m=>m.op==='test')")); g.evaluate("window.beepSetup('timeout')"); g.wait_for_timeout(60); ok('沒通會說可能哪裡沒開', '自動化的開關有沒有打開' in g.inner_text('main'))
    g.evaluate("window.beepSetup('passed')"); g.wait_for_timeout(60); ok('通了會跳回首頁說一聲', '通了！' in g.inner_text('#toast') and g.is_visible('#sheet')); sub(g, 'phone'); ok('通了會說', '通了，之後付款會自己記' in g.inner_text('main') and n(g) == 1); g.evaluate("document.querySelector('#toast').hidden=true"); g.screenshot(path='/tmp/setup2.png')
    p = page(390, 844); ok('在今天時不顯示返回今天', p.locator('[data-today]').count() == 0)
    p.click('[data-monthly="1"]'); p.click('[data-step="-1"]'); p.wait_for_timeout(60); p.screenshot(path='/tmp/back.png')
    ok('離開今天就有返回今天，沒有擠出畫面', p.is_visible('[data-today]') and p.evaluate("document.documentElement.scrollWidth<=innerWidth && (()=>{const a=document.querySelector('[data-today]').getBoundingClientRect(),b=document.querySelector('.calbar [data-step]').getBoundingClientRect();return a.right<=b.left+1&&Math.abs(a.top-b.top)<3})()"))
    p.click('[data-today]'); p.wait_for_timeout(60); ok('按了回到今天', p.locator('[data-today]').count() == 0 and p.locator('.week .now[aria-pressed=true]').count() == 1)
    p.click('.week button:not([disabled]) >> nth=0'); p.wait_for_timeout(60); p.screenshot(path='/tmp/back2.png')
    # 觸控裝置選完分類，焦點不能回到選單，不然 iPhone 會再打開一次；電腦用鍵盤的人則要留在原地
    for touch in (True, False):
        p = page(390 if touch else 1200, 844, init=f"{{const o=matchMedia.bind(window);window.matchMedia=q=>q==='(pointer:coarse)'?{{matches:{'true' if touch else 'false'}}}:o(q)}}"); notice(p, 77, '選單測試店'); p.focus('[data-pick1]'); p.select_option('[data-pick1]', '餐飲'); p.wait_for_timeout(60)
        ok('選完分類選單不會再跳出來' if touch else '用鍵盤選分類，焦點留在原地', p.input_value('[data-pick1]') == '餐飲' and p.evaluate("document.activeElement.matches('select')") != touch)
    p = page(390, 844, init="window.webkit={messageHandlers:{beep:{postMessage(){}}}};window.__beepBook=null;window.__beepLast=null;window.__beepPassed=1"); ok('設定好之後首頁只留小嗶，不再叫你設定', '讓小嗶幫你記' not in p.inner_text('main') and p.locator('.calm svg').count() == 1); p.screenshot(path='/tmp/calm.png')
    # 試算表版
    g = page(init=SHEET); g.wait_for_selector('.todo')
    ok('試算表版：沒有示範切換，店名裡的標籤不會被執行', g.is_hidden('#modes') and g.locator('#stage img').count() == 0 and '<img' in g.inner_text('.todo') and '試算表' in g.inner_text('#where'))
    g.evaluate('window.__down=true'); g.select_option('[data-pick1]', '其他'); g.click('[data-rec]'); g.wait_for_timeout(120)
    ok('試算表出錯時說明原因，選的分類留著', '找不到' in g.inner_text('#toast') and g.input_value('[data-pick1]') == '其他')
    g.evaluate('window.__down=false'); g.click('[data-rec]'); g.wait_for_timeout(120); ok('重試成功', n(g) == 0)
    g.click('#toast button'); g.wait_for_timeout(120); ok('試算表版復原', n(g) == 1 and g.evaluate('Object.keys(window.S.learned).length') == 0)
    paste(g, '玉山銀行消費 85 元，商店:甲店'); ok('試算表版也能貼上', n(g) == 2 and '讀到 1 筆' in g.inner_text('#toast'))

    # 版面
    (ROOT / 'docs').mkdir(exist_ok=True)
    for w, h in ((1200, 900), (390, 844), (320, 640)):
        for scheme in ('light', 'dark'):
            g = page(w, h, scheme); size = 'desktop' if w > 500 else 'mobile'
            if w == 390: g.screenshot(path=str(ROOT / f'docs/{size}-{scheme}-empty.png'))
            g.click('#modes [data-mode=demo]'); g.wait_for_timeout(150)
            for t in ('wait', 'edit', 'add', 'list', 'spend', 'fixed', 'bill', 'rules', 'phone', 'data', 'import', 'group'):
                if t == 'group': g.click('[data-demoinv]'); g.wait_for_timeout(200)
                elif t in ('import', 'bill', 'rules', 'phone', 'data'): sub(g, t)
                elif t == 'edit': g.click('.todo .what >> nth=0'); g.click('dialog [data-n="1"]')
                elif t == 'add': g.keyboard.press('Escape'); g.click('#plus')
                elif t == 'list': g.keyboard.press('Escape'); tab(g, 'wait'); g.click('[data-find]')
                elif t == 'spend': tab(g, 'spend')
                else: tab(g, t)
                if t == 'bill': g.click('[data-sample]'); g.wait_for_timeout(80)
                bad = g.evaluate("""()=>{const v=e=>e.offsetParent&&e.getClientRects().length,A=[...document.querySelectorAll('button,select,summary,input:not([type=checkbox]):not([type=file]),textarea')].filter(v);
                  const low=A.filter(e=>e.getBoundingClientRect().height<43.5).map(e=>e.outerHTML.slice(0,60));
                  const tiny=[...document.querySelectorAll('body *')].filter(e=>v(e)&&[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim())&&parseFloat(getComputedStyle(e).fontSize)<13).map(e=>e.outerHTML.slice(0,60));
                  return {wide:document.documentElement.scrollWidth>innerWidth,low,tiny}}""")
                ok(f'{w} {scheme} {t} 不會水平捲動、觸控夠高、字夠大 {bad}', not bad['wide'] and not bad['low'] and not bad['tiny'])
                g.evaluate('scrollTo(0,0)'); g.evaluate("document.querySelector('#toast').hidden=true")
                if w != 320 and t in ('wait', 'spend', 'fixed', 'bill', 'list', 'group'): g.screenshot(path=str(ROOT / f'docs/{size}-{scheme}-{t}.png'))
    ok(f'沒有 console 錯誤 {errors[:3]}', not errors)
    b.close()
print(f'{len(done)} 項通過')
