"""Headset tests. `npm test` runs them all, `python3 tests/run.py scan` runs those whose name contains "scan"."""
import sys, traceback
from harness import headset

SPEED = 'Math.hypot(...G_.w.s.v)'


def starts_with_go_there(h):
    assert h.default == 3


def flying_and_braking(h):
    h.button('right', 'trigger', 0.6)
    h.wait(4000)
    fast = h.js(SPEED)
    assert fast > 1, fast
    h.button('right', 'trigger', 0)
    h.button('left', 'trigger', 1)
    h.until(f'{SPEED}<.3', 40)
    h.button('left', 'trigger', 0)


def ship_holds_its_heading_until_you_thrust(h):
    h.button('right', 'trigger', 0.4)
    h.wait(2500)
    h.button('right', 'trigger', 0)
    h.wait(2500)
    nose = 'G_.nose.map(v=>+v.toFixed(3)).join()'
    before, view = h.js(nose), h.js('G_.q.map(v=>+v.toFixed(3)).join()')
    h.aim('right', 1.0, -0.2)
    h.wait(3000)
    off = h.js('Math.acos(G_.nose.reduce((a,v,i)=>a+v*G_.aim[i],0))')
    assert off > 0.3, f'the aim should have moved away from the nose: {off}'
    assert h.js(nose) == before, 'the ship turned without thrust'
    assert h.js('G_.q.map(v=>+v.toFixed(3)).join()') == view, 'the view turned without thrust'
    h.button('right', 'trigger', 0.4)
    h.until('Math.acos(Math.min(1,G_.nose.reduce((a,v,i)=>a+v*G_.aim[i],0)))<.15', 40)


def scan_is_one_pulse_with_a_cooldown(h):
    h.wait(5000)
    before = h.js('G_.au.rings||0')
    for _ in range(3):
        h.scan()
    h.wait(500)
    assert h.js('G_.au.rings') == before + 1


def scan_identifies_the_hunter_then_times_out(h):
    h.until('G_.dim<.02', 200)
    h.place_hunter(100, yaw=-0.1)
    h.wait(1500)
    h.shot('hunter-dark')
    assert h.js('G_.foeVis') and not h.js('G_.foeLit'), 'it should be a dark shape before the scan'
    h.scan()
    h.until('G_.foeLit>.5', 20)
    h.shot('hunter-scanned')
    h.until('!G_.foeLit', 200)


def hunter_pulse_is_heard(h):
    h.wait(3000)
    h.place_hunter(170)
    h.js('G_.w.foe.pinged=G_.w.time-100')
    h.until('(G_.au.pulses||0)>0', 40)
    h.shot('hunter-pulse')


def searchlight_spots_in_the_open_but_not_through_rock(h):
    h.wait(2000)
    h.place_hunter(120)
    # held on you by hand, first with a rock in the way
    h.js("""(()=>{const w=G_.w,e=w.foe,k={...w.rocks[0],p:w.s.p.map((v,i)=>v+(e.p[i]-v)*.5),v:[0,0,0],r:9};
      (w.loose??=[]).push(k);window.K=k;window.I=setInterval(()=>{const w=G_.w,e=w.foe;k.p=w.s.p.map((v,i)=>v+(e.p[i]-v)*.5);
      const d=w.s.p.map((v,i)=>v-e.p[i]),m=Math.hypot(...d);e.look=d.map(x=>x/m);e.est={p:[...w.s.p],v:[0,0,0]};e.heardAt=w.time;e.fix=1;e.light=true;e.spread=.001},10)})()""")
    h.wait(4000)
    assert not h.js('G_.w.foe.lock'), 'spotted through a rock'
    h.js('G_.w.loose=G_.w.loose.filter(k=>k!==K)')
    h.until('G_.w.foe.lock', 30)
    h.shot('spotted')


def nuke_breaks_rocks_and_kills_up_close(h):
    h.wait(2000)
    h.js("(()=>{const w=G_.w;w.t.p=w.s.p.map((x,i)=>x+[0,15,-60][i]);w.t.state='gone';G_.burst(w,null)})()")
    h.until('(G_.w.loose||[]).length>5', 30)
    h.shot('nuke')
    assert not h.js('G_.w.over')
    killed = h.js("""(()=>{const w=G_.w;for(let i=0;i<200;i++){const a=i*2.4,y=1-2*(i%20)/20,r=Math.sqrt(1-y*y),
      p=w.s.p.map((x,k)=>x+[Math.cos(a)*r,y,Math.sin(a)*r][k]*5);if(G_.clear(w,p,w.s.p)){w.t.p=p;G_.burst(w,null);return w.over==='hit'}}})()""")
    assert killed


def footsteps_rule_hears_you_only_if_you_move_as_its_pulse_passes(h):
    h.wait(2000)
    h.js('G_.FOE.footsteps=true')
    h.place_hunter(150)
    h.js('window.N=G_.au.pulses||0;G_.w.foe.pinged=G_.w.time-100')
    h.until('(G_.au.pulses||0)>N', 40)
    h.until('!G_.w.foe.wave', 40)  # wait until it is right past
    assert not h.js('G_.w.foe.log.heard'), 'heard a ship that was still'
    h.button('right', 'trigger', 0.5)
    h.wait(1500)
    assert not h.js('G_.w.foe.log.heard'), 'heard between pulses'
    h.js('G_.w.foe.pinged=G_.w.time-100')
    h.until('G_.w.foe.log.heard>0', 40)
    h.button('right', 'trigger', 0)


def its_pulses_do_not_find_a_drifting_ship(h):
    h.wait(2500)
    h.place_hunter(60)
    h.js('G_.w.foe.look=[0,1,0];G_.w.s.v=[0,0,-1.5];window.N=G_.au.pulses||0')
    for _ in range(3):
        h.js('G_.w.foe.pinged=G_.w.time-100;window.N=G_.au.pulses||0')
        h.until('(G_.au.pulses||0)>N', 40)
        h.wait(1200)
    assert h.js("G_.w.foe.state==='patrol'&&!G_.w.foe.log.heard&&G_.w.foe.fix<.2"), h.js('[G_.w.foe.state,G_.w.foe.fix]')


def while_hunting_it_hears_thrust_without_pulses_then_pulses_again(h):
    h.wait(2000)
    h.place_hunter(150)
    h.js("Object.assign(G_.w.foe,{state:'seek',light:true,fix:.3,pinged:0,heardAt:G_.w.time,est:{p:[9e3,0,0],v:[0,0,0]}})")
    h.button('right', 'trigger', 0.95)
    h.until('G_.w.foe.fix>.45||G_.w.foe.lock', 60)
    assert h.js("G_.w.foe.state=='seek'&&G_.w.foe.pinged<1"), 'it should not pulse while hunting'
    h.button('right', 'trigger', 0)
    h.wait(2500)
    h.js("(e=>{e.look=e.p.map((x,i)=>(x-G_.w.s.p[i])/e.R)})(G_.w.foe)")  # beam turned away
    h.js("Object.assign(G_.w.foe,{lock:false,light:false,heardAt:-1e9,seen:-1e9});G_.w.s.sig=G_.w.s.glow=0;window.N=G_.w.time")
    h.until("G_.w.foe.state=='patrol'&&G_.w.foe.pinged>=N", 30)


def torpedo_goes_to_your_last_position_when_the_lock_breaks(h):
    h.wait(2000)
    h.place_hunter(230)
    h.js('Object.assign(G_.w.foe,{tubes:1,cool:0})')
    # the beam is held on you, until K puts a rock in the way
    h.js("""(()=>{const w=G_.w,k={...w.rocks[0],p:[9e3,0,0],v:[0,0,0],r:7};window.K=k;window.HIDE=false;(w.loose??=[]).push(k);
      window.I=setInterval(()=>{const w=G_.w,e=w.foe;if(!e)return;k.p=HIDE?w.s.p.map((v,i)=>v+(e.p[i]-v)*14/e.R):[9e3,0,0];k.v=[0,0,0];
      if(!w.loose.includes(k))w.loose.push(k);Object.assign(e,{light:true,state:'seek',heardAt:w.time,fix:1,spread:.001});
      e.look=w.s.p.map((v,i)=>(v-e.p[i])/e.R);e.est={p:[...w.s.p],v:[...w.s.v]};if(w.ts?.length)e.tubes=0},8)})()""")
    h.until("G_.w.ts&&G_.w.ts.length>0", 60)
    assert not h.js('G_.w.ts[0].dumb')
    h.js('window.HIDE=true')
    h.until('G_.w.ts[0]?.dumb', 10)
    h.shot('lock-broken')
    h.js("G_.w.s.v=[0,9,0];window.L=[...G_.w.ts[0].c.last.p];window.B=null;window.J=setInterval(()=>{const c=G_.w.clouds?.at(-1);if(c&&!B)B=Math.hypot(...c.p.map((x,i)=>x-L[i]))},5)")
    h.until('B!==null', 60)
    assert h.js('B') < 25, h.js('B')


def patrol_hears_a_loud_engine_at_any_time(h):
    h.wait(2000)
    h.place_hunter(150)
    h.wait(1000)
    assert h.js('G_.w.foe.state') == 'patrol'
    h.js('window.I=setInterval(()=>{const w=G_.w,e=w.foe;if(e&&w.s.nose)e.p=w.s.p.map((v,i)=>v-w.s.nose[i]*150)},8)')  # behind you
    h.button('right', 'trigger', 0.9)
    h.until("G_.w.foe.state==='seek'", 40)


def slow_burn_goes_unheard(h):
    h.wait(2000)
    h.place_hunter(220)
    h.js('G_.w.foe.look=[0,1,0]')
    h.button('right', 'trigger', 0.2)
    h.wait(4000)
    h.js('G_.w.foe.pinged=G_.w.time-100')
    h.wait(6000)
    assert h.js('Math.hypot(...G_.w.s.v)') > 0.3, 'it should be moving'
    assert h.js('G_.w.foe.state') == 'patrol', h.js('[G_.w.foe.fix,G_.w.s.sig]')


def hitting_a_rock_brings_the_hunter(h):
    h.wait(2500)
    h.place_hunter(300)
    h.js('G_.w.foe.look=[0,1,0];G_.w.foe.pinged=G_.w.time')
    h.js("""(()=>{const w=G_.w,k=w.rocks.filter(k=>k.r>5).sort((a,b)=>Math.hypot(...a.p.map((v,i)=>v-w.s.p[i]))-Math.hypot(...b.p.map((v,i)=>v-w.s.p[i])))[0];
      w.s.p=[k.p[0],k.p[1]+k.r*1.04+1.5,k.p[2]];w.s.v=[0,-5,0]})()""")
    h.until('G_.w.clang', 30)
    h.until("G_.w.foe.state==='seek'", 30)


def point_and_burn_steers_from_each_squeeze(h):
    h.wait(1500)
    h.press('right', 'a-button')
    h.until('G_.scheme===1', 10)
    h.aim('right', 0.5, -0.3)
    h.js('window.N=[...G_.nose];window.Q=G_.q.join()')
    h.button('right', 'trigger', 0.5)
    h.wait(2500)
    assert h.js('Math.acos(Math.min(1,G_.nose.reduce((a,v,i)=>a+v*N[i],0)))') < 0.02, 'a still hand should fly straight'
    h.aim('right', 0.1, -0.3)
    h.until('Math.acos(Math.min(1,G_.nose.reduce((a,v,i)=>a+v*N[i],0)))' + '>.4', 20)
    assert h.js('G_.q.join()===Q'), 'the view should stay put'


def draw_the_burn_plans_then_burns(h):
    h.wait(1500)
    h.js('G_.scheme=2')
    h.hand('right', 0.15, -0.3, -0.3)
    h.wait(400)
    h.js('window.N=[...G_.nose]')
    h.button('right', 'trigger', 0.4)
    h.wait(500)
    h.hand('right', 0.25, -0.2, -0.36)
    h.wait(1500)
    assert h.js('G_.plan.len>.1&&!G_.plan.on&&G_.thr===0') and h.js('Math.acos(Math.min(1,G_.nose.reduce((a,v,i)=>a+v*N[i],0)))') < 0.01, 'planning should not fly'
    h.shot('draw-the-burn')
    h.button('right', 'trigger', 1)
    h.until('G_.plan.on&&G_.thr>.3&&Math.hypot(...G_.w.s.v)>1', 30)
    h.button('right', 'trigger', 0)
    h.until('G_.thr===0&&!G_.plan', 10)


def go_there_flies_itself_and_stops(h):
    h.wait(1500)
    h.js('G_.scheme=3')
    h.hand('right', 0.15, -0.3, -0.3)
    h.wait(400)
    h.button('right', 'trigger', 0.5)
    h.wait(500)
    h.hand('right', 0.21, -0.27, -0.35)
    h.wait(800)
    h.button('right', 'trigger', 0)
    h.until('G_.goal', 10)
    h.js('window.P=[...G_.goal.p]')
    h.until('!G_.goal', 150)
    assert h.js('Math.hypot(...P.map((v,i)=>v-G_.w.s.p[i]))') < 5 and not h.js('G_.w.clang')


def thumbstick_turns_the_ship(h):
    h.wait(1500)
    h.js("G_.scheme=4;window.N=[...G_.nose];XD.controllers.left.updateAxes('thumbstick',1,0)")
    h.until('Math.acos(Math.min(1,G_.nose.reduce((a,v,i)=>a+v*N[i],0)))' + '>.5', 20)


def several_hunters_work_at_once(h):
    h.wait(2000)
    h.place_hunter(90, yaw=-0.4)
    h.js('window.A=G_.w.foe;G_.arrive(G_.w,150);G_.arrive(G_.w,200);window.F=G_.w.foes')
    h.js("for(const e of F)Object.assign(e,{state:'patrol',cool:1e9,tubes:0,pinged:G_.w.time+1e6,look:[0,1,0]})")
    h.wait(1500)
    assert h.js('F.length') == 3 and h.js('G_.drawn') == 3, h.js('[F.length,G_.drawn]')
    # each has its own state, and only the one that fired guides its torpedo
    h.js("window.I=setInterval(()=>{const w=G_.w,e=A;Object.assign(e,{light:true,state:'seek',heardAt:w.time,fix:1});e.look=w.s.p.map((v,i)=>(v-e.p[i])/e.R);e.est={p:[...w.s.p],v:[...w.s.v]}},8);A.tubes=9;A.cool=0")
    h.until('A.lock&&G_.w.foe===A', 40)
    assert h.js('F.filter(e=>e.lock).length') == 1
    h.until('G_.w.ts?.length>0', 40)
    h.shot('three-hunters')
    assert h.js('G_.w.ts[0].by===A&&!G_.w.ts[0].dumb')
    h.js('G_.w.foes=G_.w.foes.filter(e=>e!==A)')
    h.until('!G_.w.ts[0]||G_.w.ts[0].dumb', 20)
    h.until('G_.drawn<=2', 20)


def hunter_kills_a_noisy_ship_then_you_fly_again(h):
    h.wait(2000)
    h.place_hunter(130, quiet=False)
    h.button('right', 'trigger', 0.9)
    h.until("G_.w.ts&&G_.w.ts.length>0", 180)
    h.until('(G_.au.counts||0)>0', 90)  # it commits, and you hear the countdown
    h.until("G_.w.over==='hit'", 120)
    h.until('!G_.w.over', 60)


TESTS = [
    starts_with_go_there,
    flying_and_braking,
    ship_holds_its_heading_until_you_thrust,
    scan_is_one_pulse_with_a_cooldown,
    scan_identifies_the_hunter_then_times_out,
    hunter_pulse_is_heard,
    searchlight_spots_in_the_open_but_not_through_rock,
    nuke_breaks_rocks_and_kills_up_close,
    footsteps_rule_hears_you_only_if_you_move_as_its_pulse_passes,
    its_pulses_do_not_find_a_drifting_ship,
    while_hunting_it_hears_thrust_without_pulses_then_pulses_again,
    torpedo_goes_to_your_last_position_when_the_lock_breaks,
    patrol_hears_a_loud_engine_at_any_time,
    slow_burn_goes_unheard,
    hitting_a_rock_brings_the_hunter,
    point_and_burn_steers_from_each_squeeze,
    draw_the_burn_plans_then_burns,
    go_there_flies_itself_and_stops,
    thumbstick_turns_the_ship,
    several_hunters_work_at_once,
    hunter_kills_a_noisy_ship_then_you_fly_again,
]

if __name__ == '__main__':
    wanted = sys.argv[1] if len(sys.argv) > 1 else ''
    failed = 0
    for test in [t for t in TESTS if wanted in t.__name__]:
        try:
            with headset() as h:
                test(h)
            print('ok    ', test.__name__, flush=True)
        except Exception:
            failed += 1
            print('FAILED', test.__name__, flush=True)
            traceback.print_exc()
    sys.exit(bool(failed))
