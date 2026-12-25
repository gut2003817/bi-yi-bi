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
    def quick(g, a, m, key='Enter'): g.fill('#qa', str(a)); g.fill('#qm', m); g.press('#qm', key); g.wait_for_timeout(70)

    # 猜不到分類的那筆會自己展開，其他的要按「改一下」
    def expand(g):
        if g.locator('main [data-more]').count(): g.click('main [data-more]')

    # 我的帳本：打開就能用
    g = page(390, 844)
    ok('一打開是空的「我的帳本」，不是示範', g.get_attribute('#modes [data-mode=mine]', 'aria-pressed') == 'true' and '還是空的' in g.inner_text('main') and '虛構' not in g.inner_text('body'))
    quick(g, '1,085', '路易莎咖啡')
    r = st(g)['rows'][0]
    ok('兩格加 Enter 就進待確認，分類已猜好，有說原因', n(g) == 1 and r['status'] == 'pending' and r['amount'] == 1085 and r['cat'] == '咖啡飲料' and '內建規則：店名有「路易莎」' in g.inner_text('main'))
    ok('記完游標回到金額，可以接著記', g.evaluate('document.activeElement.id') == 'qa' and g.input_value('#qa') == '')
    g.click('#go'); ok('沒填金額會說', '先填金額' in g.inner_text('#qe'))
    g.click('#toast button'); g.wait_for_timeout(60); ok('剛記的可以馬上不要', n(g) == 0)
    # 貼上
    g.click('#swap'); md = g.evaluate("(()=>{const p=tw(Date.now()-864e5);return p.m+'/'+p.d})()")
    g.fill('#qp', f'{md} 12:10 玉山銀行 末四碼1234消費 120 元，商店:阿義小館\n您的驗證碼為 482913，請勿告訴別人\n{md} 18:30 LINE Pay 付款 NT$ 55 付款完成。商店名稱: 路易莎咖啡\n卡號 4311-9522-1234-5678，消費 300 元，商店:小日子')
    g.click('#go'); g.wait_for_timeout(100); s = st(g); raw = json.dumps(s)
    ok('一次貼四則：三筆進來，驗證碼略過並說明', n(g) == 3 and '讀到 3 筆' in g.inner_text('#toast') and '驗證碼' in g.inner_text('#toast'))
    ok('卡號和驗證碼都沒有存下來', '9522' not in raw and '482913' not in raw and '5678' in raw)
    g.click('#swap')
    # 確認、改、復原
    expand(g); g.fill('#wn', '寫到一半'); g.focus('#wn'); g.evaluate("document.querySelector('#wn').setSelectionRange(2,2)")
    g.evaluate("(()=>{const o=normalize(JSON.parse(localStorage.getItem('beep-book'))),t=JSON.stringify(stamp(o,apply(o,'add',{patch:{amount:9,merchant:'背景進來的'}},Date.now()).state,Date.now()));localStorage.setItem('beep-book',t);dispatchEvent(new StorageEvent('storage',{key:'beep-book',newValue:t}))})()"); g.wait_for_timeout(80)
    ok('背景有新帳時，正在打的字、焦點、游標都在', g.input_value('#wn') == '寫到一半' and g.evaluate("document.activeElement.id+document.activeElement.selectionStart") == 'wn2')
    before = n(g)
    g.evaluate("for (const o of [{isComposing:true},{keyCode:229}]) document.querySelector('#wn').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,...o}))")
    ok('選字的 Enter 不送出', n(g) == before)
    g.fill('#wa', '0'); g.press('#wa', 'Enter'); ok('金額 0 擋下', '大於 0' in g.inner_text('[data-err]'))
    g.fill('#wa', '３５'); g.fill('#wm', '沒見過的店'); g.click('main [data-cat="學習"]'); g.fill('#wd', '2026-01-05T08:30'); g.press('#wn', 'Enter'); g.wait_for_timeout(80)
    s = st(g); x = [r for r in s['rows'] if r['merchant'] == '沒見過的店'][0]
    ok('改分類、金額、日期後送出，習慣記住，原文刪掉', x['amount'] == 35 and x['cat'] == '學習' and x['note'] == '寫到一半' and x['raw'] == '' and s['learned'].get('沒見過的店') == {'學習': 1} and g.evaluate('stampOf(%d)' % x['at']) == '2026-01-05 08:30')
    g.click('#toast button'); g.wait_for_timeout(80); ok('復原連習慣一起退回', n(g) == before and '沒見過的店' not in st(g)['learned'])
    g.reload(); g.wait_for_timeout(150); ok('重新整理後資料還在', n(g) == before)
    # 分帳
    while n(g): g.click('main [data-cat="餐飲"]') if g.locator('main [data-cat="餐飲"]').count() else None; g.click('main [data-ok]'); g.wait_for_timeout(60)
    ok('全部確認完', '都看完了' in g.inner_text('main'))
    quick(g, 1000, '慶生火鍋'); expand(g); g.click('[data-n="1"]'); g.click('[data-n="1"]')
    ok('三人分，零頭算自己', '每人 333，我出 334' in g.inner_text('[data-split]'))
    g.fill('#who0', '小安'); g.fill('#who1', '阿哲'); g.click('main [data-ok]'); g.wait_for_timeout(60); tab(g, 'list')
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
    g.click('[data-wipe]'); ok('清除要再確認一次', len(live(st(g))) == had and '不能復原' in g.inner_text('dialog'))
    g.click('dialog [data-close]'); ok('按先不要就沒事', len(live(st(g))) == had)
    g.click('[data-wipe]'); g.click('[data-wiped]'); g.wait_for_timeout(80); ok('清掉了', st(g)['rows'] == [] and st(g)['rules'] == {})
    sub(g, 'data'); g.click('main [data-pick=backup]'); g.fill('#paste-in', '亂打'); g.click('[data-load]'); ok('壞備份擋下', '讀不懂' in g.inner_text('#perr'))
    g.fill('#paste-in', backup); g.click('[data-load]'); g.wait_for_timeout(80); g.reload(); g.wait_for_timeout(100); ok('清除後還能從備份還原，重新整理也在', len(live(st(g))) == had and st(g)['rules'] == {'火鍋': '娛樂訂閱'})

    # 另一個分頁
    c = context(390, 844, 'light'); a1, a2 = c.new_page(), c.new_page(); watch(a1); watch(a2)
    for x in (a1, a2): x.goto(URL); x.wait_for_timeout(100)
    quick(a1, 10, '甲店'); quick(a2, 20, '乙店'); a1.wait_for_timeout(100); ok('兩個分頁都記，不會互相蓋掉', n(a1) == 2 and n(a2) == 2 and len(st(a1)['rows']) == 2)

    # 示範
    g = page(); quick(g, 77, '我的真帳'); mine = st(g)['rows']; g.click('#modes [data-mode=demo]'); g.wait_for_timeout(200)
    ok('示範有明顯標示，三筆待確認', '虛構' in g.inner_text('#demo') and n(g) == 3 and '兩則通知已合併' in g.inner_text('main'))
    g.click('main [data-ok]'); g.wait_for_timeout(60); g.click('[data-sim]'); g.wait_for_timeout(60); ok('在示範裡怎麼按都不動到真帳', st(g)['rows'] == mine)
    ok('一次記好和復原', True if g.locator('[data-known]').count() == 0 else (g.click('[data-known]'), g.wait_for_timeout(150), g.click('#toast button'), g.wait_for_timeout(150), n(g) >= 2)[-1])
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
    g.click('[data-get=Code]'); g.wait_for_timeout(250); ok('複製後端程式', 'function doPost' in clip(g))
    g.click('#demo [data-mode=mine]'); tab(g, 'wait'); ok('回到我的帳本，真帳還在', n(g) == 1 and '我的真帳' in g.input_value('#wm'))

    g = page(init="Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked')}})")
    quick(g, 5, '甲'); ok('瀏覽器不給存也能用，而且會說', n(g) == 1 and '關掉就會不見' in g.inner_text('#where'))

    # 雲端
    g = page(init=cloud('{wait:400,delay:300,cacheFirst:true}')); quick(g, 5, '等雲端時記的'); w = g.evaluate('__cloud.writes.length')
    ok('雲端還沒回應時照樣能記，也不會寫雲端', n(g) == 1 and w == 0 and '找雲端' in g.inner_text('#where'))
    g.wait_for_timeout(1900); ok('連上後同步，並說明存在哪', g.evaluate('__cloud.docs.size') == 2 and '私人雲端' in g.inner_text('#where'))
    with g.expect_popup() as pop: g.evaluate("window.open('about:blank')")
    c = g.context; h = pop.value; watch(h); h.add_init_script(cloud(other=True)); h.goto(URL); h.wait_for_timeout(500)
    ok('第二台裝置打開就看得到', n(h) == 1 and '等雲端時記的' in h.input_value('#wm'))
    expand(g); g.click('main [data-cat="購物"]'); g.click('main [data-ok]'); quick(h, 8, '第二台記的'); g.wait_for_timeout(2200)
    ok('兩台同時改，都留下', n(g) == 1 and n(h) == 1 and g.evaluate("JSON.parse(localStorage.getItem('beep-book')).rows.map(r=>r.merchant+r.cat).sort().join()") == h.evaluate("JSON.parse(localStorage.getItem('beep-book')).rows.map(r=>r.merchant+r.cat).sort().join()") and '購物' in h.evaluate("JSON.parse(localStorage.getItem('beep-book')).rows.map(r=>r.cat).join()"))
    w = g.evaluate('__cloud.writes.length'); g.wait_for_timeout(900); ok('沒有變動就不再寫雲端', g.evaluate('__cloud.writes.length') == w and g.evaluate('__cloud.overlap') == 0)
    sub(h, 'data'); h.click('[data-wipe]'); h.click('[data-wiped]'); h.wait_for_timeout(1900); ok('一台清除，雲端和另一台都清掉', st(g)['rows'] == [] and g.evaluate("[...__cloud.docs.keys()].join()") == 'meta')
    g = page(init=cloud('{db:null}')); quick(g, 5, '甲'); ok('雲端拒絕就只存本機，並說清楚', n(g) == 1 and g.inner_text('#where') == '存在這台裝置')
    g = page(init=cloud("{id:null}")); g.wait_for_timeout(100); ok('沒登入也一樣', g.inner_text('#where') == '存在這台裝置')
    g = page(init=cloud()); g.wait_for_timeout(200); g.evaluate("__cloud.fail('quota_exceeded',99)"); quick(g, 5, '甲'); g.wait_for_timeout(1000); ok('雲端滿了會說，本機照存', '滿了' in g.inner_text('#where') and len(st(g)['rows']) == 1)
    # 下載
    g = page(init=cloud("{downloads:{save:async(x)=>{window.__saved=x.filename+(await x.data.text()).length;if(window.__no)throw {code:'declined'}}}}")); quick(g, 5, '甲'); g.click('main [data-cat="其他"]'); g.click('main [data-ok]'); tab(g, 'list'); g.click('[data-csv]'); g.wait_for_timeout(80)
    ok('Claude 裡用它的下載能力', '.csv' in g.evaluate('window.__saved') and '存好了' in g.inner_text('#toast'))
    g.evaluate('window.__no=true'); g.click('[data-csv]'); g.wait_for_timeout(80); ok('使用者取消也接得住，改給複製', '沒有存檔' in g.inner_text('#toast')); g.click('#toast button'); g.wait_for_timeout(80); ok('改用複製成功', clip(g).startswith('時間,類型'))
    g = page(init=cloud()); quick(g, 5, '甲'); g.click('main [data-cat="其他"]'); g.click('main [data-ok]'); tab(g, 'list'); g.click('[data-csv]'); g.wait_for_timeout(80); ok('Claude 裡不能下載時，直接給文字', g.input_value('#dump').startswith('時間,類型')); g.keyboard.press('Escape'); ok('Esc 關閉視窗', not g.evaluate("document.querySelector('dialog').open"))

    # 試算表版
    g = page(init=SHEET); g.wait_for_selector('main [data-ok]')
    ok('試算表版：沒有示範切換，店名裡的標籤不會被執行', g.is_hidden('#modes') and g.locator('main img').count() == 0 and '<img' in g.input_value('#wm') and '試算表' in g.inner_text('#where'))
    g.evaluate('window.__down=true'); g.click('main [data-cat="其他"]'); g.click('main [data-ok]'); g.wait_for_timeout(120)
    ok('試算表出錯時說明原因，選的分類留著', '找不到' in g.inner_text('[data-err]') and g.get_attribute('main [data-cat="其他"]', 'aria-pressed') == 'true')
    g.evaluate('window.__down=false'); g.click('main [data-ok]'); g.wait_for_timeout(120); ok('重試成功', n(g) == 0)
    g.click('#toast button'); g.wait_for_timeout(120); ok('試算表版復原', n(g) == 1 and g.evaluate('Object.keys(window.S.learned).length') == 0)
    g.click('#swap'); g.fill('#qp', '玉山銀行消費 85 元，商店:甲店'); g.click('#go'); g.wait_for_timeout(120); ok('試算表版也能貼上', n(g) == 2 and '讀到 1 筆' in g.inner_text('#toast'))

    # 版面
    (ROOT / 'docs').mkdir(exist_ok=True)
    for w, h in ((1200, 900), (390, 844), (320, 640)):
        for scheme in ('light', 'dark'):
            g = page(w, h, scheme); size = 'desktop' if w > 500 else 'mobile'
            if w == 390: g.screenshot(path=str(ROOT / f'docs/{size}-{scheme}-empty.png'))
            g.click('#modes [data-mode=demo]'); g.wait_for_timeout(150)
            for t in ('wait', 'edit', 'spend', 'list', 'fixed', 'bill', 'rules', 'phone', 'data'):
                if t in ('bill', 'rules', 'phone', 'data'): sub(g, t)
                elif t == 'edit': expand(g); g.click('[data-n="1"]')
                else: tab(g, t)
                if t == 'bill': g.click('[data-sample]'); g.wait_for_timeout(80)
                bad = g.evaluate("""()=>{const v=e=>e.offsetParent&&e.getClientRects().length,A=[...document.querySelectorAll('button,select,summary,input:not([type=checkbox]):not([type=file]),textarea')].filter(v);
                  const low=A.filter(e=>e.getBoundingClientRect().height<43.5).map(e=>e.outerHTML.slice(0,60));
                  const tiny=[...document.querySelectorAll('body *')].filter(e=>v(e)&&[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim())&&parseFloat(getComputedStyle(e).fontSize)<13).map(e=>e.outerHTML.slice(0,60));
                  return {wide:document.documentElement.scrollWidth>innerWidth,low,tiny}}""")
                ok(f'{w} {scheme} {t} 不會水平捲動、觸控夠高、字夠大 {bad}', not bad['wide'] and not bad['low'] and not bad['tiny'])
                g.evaluate('scrollTo(0,0)'); g.evaluate("document.querySelector('#toast').hidden=true")
                if w != 320 and t in ('wait', 'spend', 'fixed', 'bill', 'list'): g.screenshot(path=str(ROOT / f'docs/{size}-{scheme}-{t}.png'))
    ok(f'沒有 console 錯誤 {errors[:3]}', not errors)
    b.close()
print(f'{len(done)} 項通過')
