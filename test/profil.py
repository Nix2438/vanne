from playwright.sync_api import sync_playwright
src=open('vanne.user.js').read()
UA="Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1"
with sync_playwright() as p:
    b=p.webkit.launch()
    for nom in ('avec','sans'):
        c=b.new_context(viewport={'width':393,'height':740},is_mobile=True,has_touch=True,user_agent=UA)
        if nom=='avec': c.add_init_script(src)
        g=c.new_page(); g.on('framenavigated',lambda f:print(nom,'nav',f.url[:140]) if f==g.main_frame else None); g.on('pageerror',lambda e:print(nom,'err',str(e)[:160])); g.on('response',lambda r:print(nom,r.status,r.url[:100]) if r.request.resource_type=='document' else None)
        try: g.goto('https://www.instagram.com/instagram/',timeout=60000)
        except Exception as e: print(nom,'goto',str(e)[:200])
        g.wait_for_timeout(15000)
        print(nom,g.url,g.title(),g.evaluate("[document.querySelectorAll('*').length,document.body.innerText.slice(0,300)]")); g.screenshot(path='web-'+nom+'.png')
