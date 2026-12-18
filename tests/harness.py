"""Runs the built page in Chromium with an emulated Quest 3 (IWER) and gives tests simple controls.

The page exposes its internals as `G_` when opened with #test.
"""
import contextlib, functools, http.server, math, pathlib, threading
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'tests' / 'out'


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Headset:
    def __init__(self, page):
        self.page = page
        self.errors = []
        page.on('pageerror', lambda e: self.errors.append(str(e)))
        page.on('console', lambda m: self.errors.append(m.text) if m.type == 'error' else None)

    def js(self, code):
        return self.page.evaluate(code)

    def wait(self, ms):
        self.page.wait_for_timeout(ms)

    def until(self, code, seconds=60):
        self.page.wait_for_function(code, timeout=seconds * 1000)

    def shot(self, name):
        OUT.mkdir(exist_ok=True)
        self.page.screenshot(path=str(OUT / f'{name}.png'))

    def hand(self, side, x, y, z):
        self.js(f"(()=>{{const o=XD.controllers.{side},p=G_.pit;o.position.set({x}+p[0],{y}+p[1]+XD.position.y,{z}+p[2])}})()")

    def aim(self, side, yaw, pitch):
        cy, sy, cp, sp = math.cos(yaw / 2), math.sin(yaw / 2), math.cos(pitch / 2), math.sin(pitch / 2)
        self.js(f'XD.controllers.{side}.quaternion.set({cy * sp},{sy * cp},{-sy * sp},{cy * cp})')

    def button(self, side, name, value):
        self.js(f"XD.controllers.{side}.updateButtonValue('{name}',{value})")

    def press(self, side, name):
        self.button(side, name, 1)
        self.wait(300)
        self.button(side, name, 0)

    def scan(self):
        self.press('left', 'x-button')

    def place_hunter(self, distance, yaw=0, pitch=0.15, quiet=True):
        """Puts the hunter in front of the view with a clear line. quiet: it neither fires nor pulses."""
        self.js(f"""(()=>{{const w=G_.w,q=G_.q,iq=[-q[0],-q[1],-q[2],q[3]],
          rot=(v,q)=>{{const c=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],t=c(q,v).map(x=>2*x),u=c(q,t);return v.map((x,i)=>x+q[3]*t[i]+u[i])}};
          w.foeAt=null;w.foes=[];for(let k=0;k<300;k++){{const y={yaw}+(Math.random()-.5)*k*.006,p={pitch}+(Math.random()-.5)*k*.004,
          d=rot([Math.sin(y)*Math.cos(p),Math.sin(p),-Math.cos(y)*Math.cos(p)],iq),P=w.s.p.map((v,i)=>v+d[i]*{distance});
          if(G_.clear(w,w.s.p,P)){{const e=G_.arrive(w);e.p=P;e.v=[0,0,0];return}}}}}})()""")
        if quiet:
            self.js("Object.assign(G_.w.foe,{state:'patrol',until:1e9,cool:1e9,tubes:0,pinged:G_.w.time+1e6})")


@contextlib.contextmanager
def headset():
    handler = functools.partial(Quiet, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    iwer = (ROOT / 'node_modules/iwer/build/iwer.min.js').read_text()
    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'])
        page = browser.new_page(viewport={'width': 1200, 'height': 640})
        page.add_init_script('{let s=4321;Math.random=()=>(s=(s*16807)%2147483647)/2147483647}')
        page.add_init_script(iwer + ';window.XD=new IWER.XRDevice(IWER.metaQuest3);XD.installRuntime({forceInstall:true});XD.stereoEnabled=true;')
        h = Headset(page)
        page.goto(f'http://127.0.0.1:{server.server_address[1]}/index.html#test')
        page.wait_for_timeout(1500)
        h.hand('right', 0.3, -0.35, -0.35)
        h.hand('left', -0.3, -0.35, -0.35)
        page.click('#vr')
        page.wait_for_timeout(2500)
        h.js('G_.w.foeAt=null')  # no hunter until a test asks for one
        h.hand('right', 0.25, -0.45, -0.25)
        h.aim('right', 0, -0.5)
        h.default = h.js('G_.scheme')
        h.js('G_.scheme=0')  # most tests fly by hand
        yield h
        assert not h.errors, h.errors
        browser.close()
    server.shutdown()
