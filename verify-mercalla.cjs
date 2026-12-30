// Mercalla Enterprise Systems Engineering Laboratory
// Standalone reproduction of 12 automated simulation runs. Node.js 24.
// Keep mercalla-results.json alongside this file. No network access required.
// The modular version and the browser UI are in Mercalla-Lab-GitHub.zip.
'use strict';
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');

// ===== init.js =====
;
globalThis.LABS = [];


// ===== hardware.js =====
;
// Mercalla hardware simulations. All quantities here are synthetic.
// Only the ready / valid protocol is modeled for Mercury-10.
(() => {
  'use strict';

  // Extended (39,32) Hamming word, data least significant bit first.
  // Positions 1, 2, 4, 8, 16, 32 hold check bits. Position 39 holds overall parity.
  function encode(data) {
    const bits = new Uint8Array(40);
    let check = 0, parity = 0, cursor = 0;
    for (let i = 1; i <= 38; i++) {
      if ((i & (i - 1)) === 0) continue;
      bits[i] = data >>> cursor++ & 1;
      if (bits[i]) { check ^= i; parity ^= 1; }
    }
    for (let j = 1; j <= 32; j *= 2) {
      bits[j] = Number(Boolean(check & j));
      parity ^= bits[j];
    }
    bits[39] = parity;
    return bits;
  }

  // Guaranteed for at most two distinct bit faults. Do not return untrusted data.
  function decode(bits) {
    let syndrome = 0, odd = bits[39], fix = 0;
    for (let i = 1; i <= 38; i++) {
      if (bits[i]) { syndrome ^= i; odd ^= 1; }
    }
    if (odd) fix = syndrome || 39;
    if ((!odd && syndrome) || syndrome > 38) {
      return { syndrome, odd, fix: 0, data: null };
    }
    let data = 0, cursor = 0;
    for (let i = 1; i <= 38; i++) {
      if ((i & (i - 1)) === 0) continue;
      if (bits[i] ^ Number(i === fix)) data |= 1 << cursor;
      cursor++;
    }
    return { syndrome, odd, fix, data: data >>> 0 };
  }

  function sweep(data) {
    const bits = encode(data);
    let singles = 0, doubles = 0;
    for (let a = 1; a <= 39; a++) {
      bits[a] ^= 1;
      const result = decode(bits);
      if (result.data === (data >>> 0) && result.fix === a) singles++;
      for (let b = a + 1; b <= 39; b++) {
        bits[b] ^= 1;
        const pair = decode(bits);
        if (pair.data === null && pair.odd === 0 && pair.fix === 0) doubles++;
        bits[b] ^= 1;
      }
      bits[a] ^= 1;
    }
    return { singles, doubles };
  }

  // One non-pipelined channel, sampled on rising clock edges. Busy time ends
  // when valid rises. The next edge with ready asserted retires the result.
  const LATENCY = 195;
  const IDLE = -1;
  function clock(remaining, input, ready, reset) {
    if (reset) return IDLE;
    if (remaining === IDLE) return input ? LATENCY : IDLE;
    if (remaining === 0) return ready ? IDLE : 0;
    return remaining - 1;
  }

  // Independent, seeded protocol stress test. Count only completed transfers
  // toward the target. Each forced reset must discard precisely one request.
  function stress(count, seed, maxHold = 11) {
    const rand = n => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor(seed / 4294967296 * n);
    };
    let complete = 0, aborts = 0, stalls = 0, violations = 0, ticks = 0;
    let state = IDLE;
    outer: for (let tries = 0; complete < count && tries < count * 2; tries++) {
      for (let pause = rand(6); pause > 0; pause--) {
        state = clock(state, false, true, false);
        ticks++;
        if (state !== IDLE) { violations++; break outer; }
      }
      state = clock(state, true, true, false);
      ticks++;
      const hold = rand(maxHold + 1);
      const resetAt = rand(17) === 0 ? 1 + rand(LATENCY + hold) : -1;
      for (let age = 1; age <= LATENCY + hold + 1; age++) {
        const ready = age > LATENCY + hold || age < LATENCY;
        const reset = age === resetAt;
        state = clock(state, Boolean(age % 2), ready, reset);
        ticks++;
        if (reset) {
          aborts++;
          if (state !== IDLE) { violations++; break outer; }
          continue outer;
        }
        if (age < LATENCY) {
          if (!(state > 0)) { violations++; break outer; }
        } else if (age <= LATENCY + hold) {
          if (state !== 0) { violations++; break outer; }
          if (age > LATENCY) stalls++;
        } else {
          if (state !== IDLE) { violations++; break outer; }
          complete++;
        }
      }
    }
    return { complete, aborts, stalls, ticks, violations };
  }

  const fixed = x => Number(x.toFixed(1));
  const thermal = {
    id: 'thermal',
    title: 'GPU thermal lab',
    description: 'Stress a virtual GPU, interrupt cooling and measure how quickly the thermal controller recovers.',
    theory: 'A lumped thermal model converts electrical power to heat and removes heat in proportion to airflow and temperature above ambient. The model caps power at 85 °C, releases the cap below 78 °C and cuts power at 95 °C. These are synthetic parameters for a 180-second exercise, not specifications for a physical GPU.',
    controls: [
      {key:'load', label:'Workload', min:0, max:100, step:1, unit:'%', value:85},
      {key:'fan', label:'Fan speed', min:0, max:100, step:1, unit:'%', value:75},
      {key:'ambient', label:'Ambient temperature', min:15, max:40, step:1, unit:'°C', value:24},
      {key:'fault', label:'Cooling scenario', options:['Temporary stall','Healthy','Fan offline','Restricted airflow'], value:'Temporary stall'}
    ],
    presets: [
      {name:'Fan stall',values:{}},
      {name:'Baseline',values:{fault:'Healthy'}},
      {name:'Blocked intake',values:{load:98,ambient:32,fault:'Restricted airflow'}},
      {name:'Fan outage',values:{load:100,ambient:38,fault:'Fan offline'}},
      {name:'Maximum cooling',values:{load:95,fan:100,fault:'Healthy'}}
    ],
    run({load,fan,ambient,fault}) {
      let temp = ambient + 3, peak = temp, cap = false, shutdown = false;
      let throttle = 0, peakW = 0, energy = 0, first = null, lastRelease = null;
      const values = [], labels = [], rows = [], logs = [];
      const stamp = s => String(Math.floor(s / 60)).padStart(2,'0') + ':' + String(s%60).padStart(2,'0');
      const note = (s,m) => logs.push([stamp(s),m]);
      note(0, 'Applied ' + load + '% load at ' + ambient + ' °C ambient.');
      for (let t = 0; t <= 180; t++) {
        const active = t >= 45 && fault !== 'Healthy' && (t < 105 || fault !== 'Temporary stall');
        const flow = fan * (active ? (fault === 'Restricted airflow' ? 0.35 : 0) : 1);
        if (t === 45) note(t, active ? fault + '. Effective airflow is ' + fixed(flow) + '%.' : 'Airflow held at the requested setting.');
        if (t === 105 && fault === 'Temporary stall') note(t, 'Fan control restored to ' + fan + '%.');
        if (temp >= 95 && !shutdown) {
          shutdown = true; cap = false;
          note(t,'Protection latched. Workload stopped at ' + fixed(temp) + ' °C.');
        }
        if (!shutdown && !cap && temp >= 85) {
          cap = true;
          if (first === null) { first=t; note(t,'Power cap engaged at ' + fixed(temp) + ' °C.'); }
        } else if (cap && temp < 78) {
          cap = false; lastRelease = t;
        }
        const demand = 18 + 2.9 * load;
        const power = shutdown ? 0 : cap ? Math.min(demand,60) : demand;
        const conductance = 0.85 + 5.8 * flow / 100; // W/K
        values.push(fixed(temp)); labels.push(t + 's');
        rows.push([stamp(t),fixed(temp),fixed(flow),fixed(power),shutdown ? 'Stopped' : cap ? 'Limited' : 'Normal']);
        peak = Math.max(peak,temp);
        if (t < 180) {
          peakW = Math.max(peakW, power);
          energy += power;
          throttle += Number(cap);
          // Exact one-second step at constant input, 65 J/K thermal capacity.
          const equilibrium = ambient + power / conductance;
          temp = equilibrium + (temp - equilibrium) * Math.exp(-conductance/65);
        }
      }
      if (lastRelease !== null) note(lastRelease,'Last return to requested load below 78 °C.');
      note(180,'Final temperature ' + fixed(temp) + ' °C. Energy consumed ' + fixed(energy/3600) + ' Wh.');
      logs.sort((a,b) => a[0] < b[0] ? -1 : a[0] === b[0] ? 0 : 1);
      const impaired = fault === 'Fan offline' || fault === 'Restricted airflow' || fan === 0;
      const status = shutdown || cap || fault === 'Fan offline' ? 'error' : first !== null || impaired ? 'warn' : 'ok';
      const headline = shutdown ? 'Thermal protection stopped the workload' : cap ? 'Power cap still active at 180 seconds' :
        impaired ? 'Cooling capacity is reduced' : first !== null ? 'Full power restored after throttling' : 'Workload stayed within the thermal limit';
      const summary = 'Peak temperature was ' + fixed(peak) + ' °C. ' + (shutdown ? 'Cooling lowered the temperature after shutdown. The workload remains off.' :
        cap ? 'The release threshold was not reached after the last power limit. Reduce demand or restore cooling.' :
        impaired ? 'Inspect the airflow trace before accepting this operating point.' :
        first !== null ? 'The final power limit cleared at ' + lastRelease + ' s. The simulated card finished at the requested load.' :
        'The card maintained its requested power for all 180 seconds.');
      return {
        metrics:[['Peak temp',peak.toFixed(1)+' °C'],['Peak draw',Math.round(peakW)+' W'],['Throttled',throttle+' s']],
        chart:{title:'Junction temperature',unit:'°C',values,labels,primaryName:'GPU',secondary:values.map(()=>85),secondaryName:'Power limit'},
        status, headline, summary, logs, table:{headers:['Time','Temp °C','Airflow %','Power W','Mode'],rows},
        next: fault !== 'Healthy' ? 'Repeat with Healthy cooling at the same load. Compare peak temperature and seconds under the cap.' :
          'Select Temporary stall and repeat at the same fan speed. Find the first second the cap engages.'
      };
    },
    tests:[]
  };
  const defaults = lab => Object.fromEntries(lab.controls.map(c=>[c.key,c.value]));
  const heat = p => thermal.run({...defaults(thermal),...p});
  const baseline = p => heat({fault:'Healthy',...p});
  thermal.tests = [
    ['Healthy cooling sustains the default load',()=>baseline().status==='ok' && baseline().metrics[2][1]==='0 s'],
    ['Increasing airflow lowers the steady temperature',()=>baseline({fan:95}).chart.values[180] < baseline({fan:75}).chart.values[180]],
    ['A stall starts at 45 s and clears at 105 s',()=>{const r=heat().table.rows;return r[44][2]===75 && r[45][2]===0 && r[104][2]===0 && r[105][2]===75;}],
    ['Temporary stall engages and releases the cap',()=>{const r=heat().table.rows;return r.some(v=>v[4]==='Limited') && r[180][4]==='Normal' && r[180][3]===264.5;}],
    ['Sustained loss of cooling trips the cutoff',()=>{const r=heat({fault:'Fan offline',load:100,ambient:38}).table.rows;return r[180][4]==='Stopped' && r[180][3]===0;}],
    ['Constant load converges to the heat balance',()=>Math.abs(baseline().chart.values[180] - (24+264.5/(0.85+5.8*0.75)))<0.06],
    ['Restricted airflow allows 35% of requested flow',()=>heat({fault:'Restricted airflow',fan:100}).table.rows[65][2]===35]
  ];

  // Run a reference transaction after an optional reset interruption. Keep
  // individual clock edges in the table, even when chart points are binned.
  function protocolTrace(stall, reset) {
    const abortAt = ({'Early':5,'Mid-flight':97,'At result':195})[reset] || 0;
    let state = IDLE;
    const rows = [], values = [], labels = [], logs = [];
    let start = 0, produced = 0, retired = 0;
    for (let t=0; t<=250; t++) {
      if (abortAt && t===0) {
        state=clock(state,true,false,false);
        logs.push(['Trial 1','Initial request accepted.']);
        for (let age=1;age<=abortAt;age++) state=clock(state,false,false,age===abortAt);
        if (state!==IDLE) throw Error('Reset left a request pending');
        logs.push(['Edge '+abortAt,'Reset cleared the outstanding request before completion.']);
      }
      const accept = state === IDLE;
      const valid = state === 0;
      const ready = t >= LATENCY+1+stall;
      if (accept) { start=t; logs.push(['Edge 0',abortAt ? 'New trace after reset. Fresh request accepted.' : 'Request accepted. Processing begins.']); }
      const previous = state;
      state=clock(state,accept,ready,false);
      if (state===0 && previous>0) {
        produced=t;
        logs.push(['Edge '+t,'Output valid asserted after '+(t-start)+' cycles.']);
      }
      if (valid && ready) {
        retired=t;
        logs.push(['Edge '+t,'Transfer completed after '+stall+' extra wait cycles. Input reopened.']);
      }
      const stage=state===IDLE ? 'Idle' : state===0 ? 'Valid' : 'Busy';
      rows.push([t, Number(accept), Number(ready), Number(state===0), stage, Math.max(0,state)]);
      if (t % 2 === 0 || t === LATENCY || retired) {
        labels.push('C'+t);
        values.push(Math.max(0,state));
      }
      if (retired) break;
    }
    return { rows,values,labels,logs,produced,retired };
  }
  const fpga = {
    id:'fpga',
    title:'Mercury-10 verification',
    description:'Exercise 10,000 transfers on a model of the Mercury-10 control interface under resets and stalls.',
    theory:'The channel uses a 195-cycle processing delay based on the Mercury-10 waveform. The trace starts at request acceptance and shows valid after each edge. A transfer retires on the next ready edge, plus any wait cycles. A separate seeded sweep injects resets and backpressure. Only control behavior is modeled.',
    controls:[
      {key:'stall',label:'Maximum wait',min:0,max:50,step:1,unit:' cycles',value:12},
      {key:'reset',label:'Trace reset',options:['None','Early','Mid-flight','At result'],value:'Mid-flight'},
      {key:'seed',label:'Random seed',min:1,max:999,step:1,unit:'',value:42}
    ],
    presets:[
      {name:'Reset and retry',values:{}},
      {name:'Immediate read',values:{stall:0,reset:'None'}},
      {name:'Backpressure',values:{stall:50,reset:'None'}},
      {name:'Late reset',values:{stall:4,reset:'At result'}}
    ],
    run({stall,reset,seed}) {
      const trace=protocolTrace(stall,reset);
      const suite=stress(10000,seed,stall);
      const passed=suite.complete===10000 && suite.violations===0 && trace.retired===LATENCY+1+stall;
      const count=n=>n.toLocaleString('en-US');
      return {
        metrics:[['Completed',count(suite.complete)],['Reset aborts',count(suite.aborts)],['Violations',String(suite.violations)]],
        chart:{title:'Remaining work',unit:'cycles',labels:trace.labels,values:trace.values},
        status:passed?'ok':'error',
        headline:passed?'10,000 transfers verified':'Control timing needs review',
        summary:'The trace asserted valid at cycle '+trace.produced+' and retired at cycle '+trace.retired+'. The independent seed '+seed+' sweep spent '+count(suite.stalls)+' cycles waiting for the receiver. Reset requests discarded in-flight work and were excluded from completions.',
        logs:[...trace.logs,['Sweep',count(suite.ticks)+' clock edges tested with up to '+stall+' wait cycles.']],
        table:{headers:['Edge','Accepted','Ready in','Valid out','State','Cycles left'],rows:trace.rows},
        next:stall===0?'Raise the wait to 12 cycles. Confirm the output remains valid until the receiver accepts it.':'Set the wait to zero. Check that processing still takes 195 cycles while transfer time changes.'
      };
    },
    tests:[
      ['No input keeps the channel idle',()=>clock(IDLE,false,true,false)===IDLE],
      ['New work is ignored while busy',()=>clock(87,true,true,false)===86],
      ['Output first asserts at cycle 195',()=>{const t=protocolTrace(0,'None');return t.produced===195 && t.rows[194][3]===0 && t.rows[195][3]===1;}],
      ['Backpressure holds valid until ready',()=>{const t=protocolTrace(50,'None');return t.retired===246 && t.rows.slice(195,246).every(r=>r[3]===1);}],
      ['Reset clears every busy and valid state',()=>Array.from({length:196},(_,i)=>clock(i,true,true,true)).every(s=>s===IDLE)],
      ['Late reset permits a clean replacement request',()=>protocolTrace(3,'At result').retired===199],
      ['Seed 42 passes 10,000 completed transfers',()=>{const r=stress(10000,42,12);return r.complete===10000 && !r.violations && r.aborts>0 && r.stalls>0;}],
      ['Zero wait adds no stall cycles',()=>stress(200,21,0).stalls===0]
    ]
  };

  const patterns = {'Alternating':0xaaaaaaaa,'Mixed':0x941a36f2,'All ones':0xffffffff,'All zeros':0};
  const hex = n => '0x'+(n>>>0).toString(16).padStart(8,'0').toUpperCase();
  const ecc = {
    id:'ecc',
    title:'ECC memory controller',
    description:'Flip bits in a 39-bit memory word. Verify single-bit correction and double-bit detection.',
    theory:'The encoder places 32 data bits among six Hamming parity bits and appends one overall parity bit. The decoder combines a syndrome with overall parity to locate a single error or withhold data on a two-bit error. The second position wraps after bit 39. Guarantees apply only to zero, one or two flipped bits.',
    controls:[
      {key:'pattern',label:'32-bit payload',options:Object.keys(patterns),value:'Mixed'},
      {key:'fault',label:'Injected errors',options:['None','One bit','Two bits'],value:'One bit'},
      {key:'position',label:'First bit',min:1,max:39,step:1,unit:'',value:17},
      {key:'offset',label:'Second bit offset',min:1,max:38,step:1,unit:'',value:7}
    ],
    presets:[
      {name:'Single error',values:{}},
      {name:'Double error',values:{fault:'Two bits'}},
      {name:'Parity error',values:{position:39}},
      {name:'Clean read',values:{fault:'None'}}
    ],
    run({pattern,fault,position,offset}) {
      const data=patterns[pattern], original=encode(data), received=original.slice();
      const flipped=fault==='None' ? [] : fault==='One bit' ? [position] : [position,(position+offset-1)%39+1];
      for (const k of flipped) received[k]^=1;
      const result=decode(received), check=sweep(data);
      const blocked=result.data===null;
      const rows=Array.from({length:39},(_,i)=>{
        const j=i+1;
        const role=j===39?'Overall':(j & (j-1))===0?'Check':'Data';
        return [j,role,original[j],received[j],blocked?'Held':received[j]^Number(j===result.fix)];
      });
      const summary=blocked?'Two bits changed. The controller withheld the word to prevent silent corruption. Request a clean copy before retrying the read.' :
        result.fix ? 'Bit '+result.fix+' was restored. The decoded value '+hex(result.data)+' matches the original 32-bit word.' :
        'Parity checks agreed. The decoder returned '+hex(result.data)+' without altering the word.';
      return {
        metrics:[['Syndrome',String(result.syndrome)],['Singles',check.singles+'/39'],['Pairs',check.doubles+'/741']],
        chart:{title:'Received word',unit:'bit',values:rows.map(r=>r[3]),labels:rows.map(r=>String(r[0])),bars:true},
        status:blocked?'warn':'ok',
        headline:blocked?'Double error detected and isolated':result.fix?'Single error corrected':'Clean memory read',
        summary,
        logs:[['Encode',hex(data)+' encoded as 32 data and 7 parity bits.'],
          ['Inject',flipped.length?'Flipped bit positions '+flipped.join(' and ')+'.':'No faults injected.'],
          ['Decode','Syndrome '+result.syndrome+' with '+(result.odd?'odd':'even')+' overall parity.'],
          ['Read',blocked?'Read blocked. Escalate to memory recovery.':'Returned '+hex(result.data)+'.'],
          ['Sweep',check.singles+' single errors corrected and '+check.doubles+' double errors detected for this payload.']],
        table:{headers:['Bit','Role','Encoded','Received','After check'],rows},
        next:blocked?'Change to One bit at the same first position. Verify the decoder now returns the original word.':'Inject two distinct errors and confirm the decoder blocks the read even when overall parity is even.'
      };
    },
    tests:[
      ['All four clean payloads round-trip',()=>Object.values(patterns).every(n=>{const r=decode(encode(n));return r.data===n&&!r.odd&&!r.syndrome&&!r.fix;})],
      ['Data bit 31 survives unsigned conversion',()=>decode(encode(0x80000000)).data===0x80000000],
      ['A lone overall parity error maps to position 39',()=>{const x=encode(57);x[39]^=1;const r=decode(x);return r.fix===39 && r.syndrome===0 && r.data===57;}],
      ['Parity and data faults together block the read',()=>{const x=encode(57);x[39]^=1;x[3]^=1;return decode(x).data===null;}],
      ['All 39 single faults corrected for each payload',()=>Object.values(patterns).every(n=>sweep(n).singles===39)],
      ['All 741 bit pairs detected for each payload',()=>Object.values(patterns).every(n=>sweep(n).doubles===741)],
      ['Position wraparound flips two distinct bits',()=>ecc.run({...defaults(ecc),fault:'Two bits',position:39,offset:1}).table.rows.filter(r=>r[2]!==r[3]).length===2]
    ]
  };

  globalThis.LABS.push(thermal, fpga, ecc);
})();

// ===== systems.js =====
;
// Mercalla systems models. Each run starts from a fresh synthetic machine.
;(function () {
'use strict'

// One instruction takes one tick. The simulated MMU records, but does not
// charge, page-in latency. An invalid write returns a fault to its caller.
function schedule(policy, quantum, frames, guarded) {
  const jobs = [
    ['A', 'Indexer', 0, 12, 3], ['B', 'Input', 1, 3, 1],
    ['C', 'Renderer', 2, 8, 2], ['D', 'Logger', 4, 4, 4]
  ].map(([id,name,arrival,cost,priority]) =>
    ({id,name,arrival,cost,left:cost,priority,start:null,end:null}))
  const queue=[], ram=new Map(), trace=[], faults=[], firstWait=[], switches=[]
  const refs=[0,1,0,2,1,2,0,3,0,3,1,2]
  let cpu=null, last=null, slice=0, changes=0, denies=0, writes=0, evicted=0
  for(let t=0;t<jobs.reduce((sum,j)=>sum+j.cost,0);t++){
    queue.push(...jobs.filter(j=>j.arrival===t))
    if(cpu && ((policy==='rr' && slice>=quantum)||policy==='short'||policy==='priority')){
      queue.push(cpu); cpu=null
    }
    if(!cpu){
      if(policy==='short') queue.sort((a,b)=>a.left-b.left||a.arrival-b.arrival)
      if(policy==='priority') queue.sort((a,b)=>a.priority-b.priority||a.arrival-b.arrival)
      cpu=queue.shift(); slice=0
    }
    if(cpu!==last){
      if(last) changes++
      switches.push({time:t,id:cpu.id,length:0})
    }
    switches[switches.length-1].length++
    if(cpu.start===null){cpu.start=t; firstWait.push(t-cpu.arrival)}
    const index=cpu.cost-cpu.left, page=refs[index], key=cpu.id+'.'+page
    const write=index===2
    if(write && guarded) denies++
    else {
      if(write) writes++
      if(!ram.has(key)){
        faults.push({t,key})
        if(ram.size===frames){ram.delete(ram.keys().next().value);evicted++}
      }
      ram.delete(key);ram.set(key,t)
    }
    trace.push({id:cpu.id,resident:ram.size,miss:faults.length,denies,key,t})
    last=cpu;cpu.left--;slice++
    if(!cpu.left){cpu.end=t+1;cpu=null}
  }
  return {jobs,trace,changes,denies,writes,evicted,miss:faults.length,switches,
    response:firstWait.reduce((a,b)=>a+b,0)/jobs.length,
    wait:jobs.reduce((sum,j)=>sum+j.end-j.arrival-j.cost,0)/jobs.length}
}
const schedulers={'Round robin':'rr','First come, first served':'fifo','Shortest remaining':'short','Preemptive priority':'priority'}
const aurora={
  id:'aurora', title:'Mercalla OS Aurora 2.0',
  description:'Schedule four processes, trace page faults and enforce write protection on simulated code pages.',
  theory:'The CPU executes 27 instructions across four processes. Incoming jobs enter the queue before a time slice expires. Each process attempts one write to its own code page. Pages share a least-recently-used cache, with a unique address space per job. Page faults are counted without adding disk latency.',
  controls:[
    {key:'policy',label:'CPU policy',options:Object.keys(schedulers),value:'Round robin'},
    {key:'quantum',label:'Round robin slice',min:1,max:8,step:1,unit:' ticks',value:2},
    {key:'frames',label:'Physical frames',min:1,max:16,step:1,unit:'',value:5},
    {key:'guard',label:'Code pages',options:['Read only','Writable simulation'],value:'Read only'}
  ],
  presets:[
    {name:'Mixed workload',values:{}},
    {name:'Memory pressure',values:{policy:'Shortest remaining',frames:1}},
    {name:'Input priority',values:{policy:'Preemptive priority',frames:12}},
    {name:'Permission audit',values:{guard:'Writable simulation'}},
    {name:'Long job first',values:{policy:'First come, first served',frames:4}}
  ],
  run(p){
    const r=schedule(schedulers[p.policy],p.quantum,p.frames,p.guard==='Read only')
    const baseline=schedule('fifo',p.quantum,p.frames,p.guard==='Read only')
    const input=r.jobs[1], delay=input.start-input.arrival
    const spans=r.switches.map(s=>s.id+'×'+s.length).join(' ')
    return {
      metrics:[['Mean wait',r.wait.toFixed(2)+' ticks'],['Page faults',String(r.miss)],['Writes denied',r.denies+'/4']],
      chart:{title:'Cumulative page faults by tick',unit:'',values:r.trace.map(x=>x.miss),labels:r.trace.map(x=>x.t+1),
        secondary:baseline.trace.map(x=>x.miss),primaryName:'Selected policy',secondaryName:'First come'},
      status:r.writes?'error':delay>3?'warn':'ok',
      headline:r.writes?'Writable mappings allowed four code changes':delay>3?'The input process waited '+delay+' ticks':'All four jobs finished with protected code',
      summary:(r.writes?'The permissive model accepted four writes to code pages. Restore read-only mappings before comparing performance. ':'All four invalid writes were denied. ')+
        'The input job waited '+delay+(delay===1?' tick':' ticks')+' for its first turn, compared with '+(baseline.jobs[1].start-1)+' under first come, first served. The run used '+r.changes+' context switches and '+r.evicted+' page evictions.',
      logs:[
        ['Boot','Loaded '+p.frames+' frames with '+p.guard.toLowerCase()+' code pages.'],
        ['Dispatch',p.policy+(p.policy==='Round robin'?' with a '+p.quantum+' tick slice.':'. The slice applies only to round robin.')],
        ['CPU trace',spans],
        ['Memory',r.miss+' page loads and '+r.evicted+' evictions. '+r.denies+' protection faults returned to callers.'],
        ['Tick 27','All processes exited. Mean first response took '+r.response.toFixed(2)+' ticks.']
      ],
      table:{headers:['Job','Arrival','First tick','CPU ticks','Finish','Wait'],rows:r.jobs.map(j=>[j.id+' · '+j.name,j.arrival,j.start,j.cost,j.end,j.end-j.arrival-j.cost])},
      next:r.writes?'Set code pages to read only and confirm all four writes are denied.':'Keep the memory size fixed and compare the input delay and page faults under round robin and shortest remaining.'
    }
  },
  tests:[
    ['First come completes jobs at ticks 12, 15, 23 and 27',()=>schedule('fifo',2,4,true).jobs.map(j=>j.end).join() ==='12,15,23,27'],
    ['Round robin gives the first three slices to A, B and C',()=>schedule('rr',2,4,true).trace.slice(0,6).map(x=>x.id).join('')==='AABBCC'],
    ['The high priority input job preempts the indexer',()=>schedule('priority',2,2,true).jobs[1].end===4],
    ['Shortest remaining gives the logger the CPU at tick 4',()=>schedule('short',2,2,true).jobs[3].start===4],
    ['Read-only mappings deny each attempted write',()=>schedule('rr',3,4,true).denies===4],
    ['The writable model records four modifications',()=>schedule('rr',3,4,false).writes===4],
    ['One frame forces 23 page loads for the protected workload',()=>schedule('fifo',1,1,true).miss===23],
    ['A large cache stores 13 distinct process pages',()=>schedule('rr',2,16,true).miss===13],
    ['512 policy, slice and memory combinations conserve CPU time',()=>Object.values(schedulers).every(k=>{
      for(let q=1;q<=8;q++) for(let f=1;f<=16;f++){
        const r=schedule(k,q,f,true)
        if(r.trace.length!==27||r.trace.some(x=>x.resident>f)||
          r.jobs.some(j=>j.start<j.arrival||j.end-j.start<j.cost||j.left!==0||r.trace.filter(x=>x.id===j.id).length!==j.cost)) return false
      } return true
    })]
  ]
}

// Each guest has immutable input and a checkpointed cursor. The durable
// checkpoint store survives a simulated host outage, unlike guest memory.
function virtualize(cores,memory,interval,fault,restore,mode){
  const jobs=[['API',4,4,80],['Search',3,3,60],['Queue',2,2,42],['Logs',1,2,36]]
    .map(([id,ram,limit,cost])=>({id,ram,limit,cost,done:0,snap:0,cpu:0,checkpointCount:0,active:false,finish:null,wait:0,lost:0}))
  const history=[]
  let cursor=0, lost=0, maxRam=0, retained=0, outages=0, waiting=0
  const total=jobs.reduce((s,j)=>s+j.cost,0)
  for(let t=1;t<=40;t++){
    const down=fault && (t===fault||t===fault+1)
    let used=0, ran=0
    if(t===fault){
      for(const j of jobs){
        if(j.finish) continue
        const next=restore?j.snap:0
        retained+=next
        lost+=j.done-next
        j.lost=j.done-next; j.done=next; j.active=false
      }
    }
    for(const j of jobs) j.slot=0
    if(down) outages++
    else {
      for(const j of jobs) if(j.active)used+=j.ram
      for(const j of jobs){
        if(!j.active && !j.finish && j.ram+used<=memory){ j.active=true;used+=j.ram }
        if(!j.active && !j.finish) {j.wait++;waiting++}
      }
      maxRam=Math.max(maxRam,used)
      if(mode==='priority') cursor=0
      while(ran<cores){
        let picked=false
        for(let i=0;i<jobs.length;i++){
          const j=jobs[cursor]
          if(j.active && j.slot<j.limit && j.done<j.cost){
            j.slot++;j.cpu++;j.done++;ran++;picked=true
            if(mode==='fair') cursor=(cursor+1)%jobs.length
            break
          }
          cursor=(cursor+1)%jobs.length
        }
        if(!picked) break
      }
      for(const j of jobs)if(j.active){
        if(j.done===j.cost){j.finish=t;j.active=false}
        else if(t%interval===0){j.snap=j.done;j.checkpointCount++}
      }
    }
    const done=jobs.reduce((s,j)=>s+j.done,0)
    history.push({t,down,done,ran,used,slots:jobs.map(j=>j.slot),progress:jobs.map(j=>j.done)})
  }
  const complete=jobs.filter(j=>j.finish).length
  const done=history[history.length-1].done
  return {history,jobs,total,maxRam,waiting,lost,retained,outages,complete,done}
}
const hypervisor={
  id:'hypervisor',title:'Mercury hypervisor',
  description:'Allocate CPU and RAM across four guests, interrupt the host and compare snapshot recovery with cold restart.',
  theory:'This discrete model schedules 218 work units over 40 ticks. A guest keeps its RAM reservation until completion or a host outage. Each guest has a CPU cap and a checkpoint cursor. Completed jobs persist. A host outage pauses the scheduler for two ticks. The model assumes replayable input and zero snapshot overhead.',
  controls:[
    {key:'cores',label:'Host CPU',min:1,max:12,step:1,unit:' cores',value:7},
    {key:'memory',label:'Host memory',min:4,max:12,step:1,unit:' GiB',value:10},
    {key:'mode',label:'Dispatch',options:['Fair rotation','API first'],value:'Fair rotation'},
    {key:'fault',label:'Host outage',options:['Tick 13','Tick 7','Tick 19','No outage'],value:'Tick 13'},
    {key:'interval',label:'Snapshot interval',min:1,max:16,step:1,unit:' ticks',value:5},
    {key:'restore',label:'Recovery policy',options:['Last snapshot','Cold restart'],value:'Last snapshot'}
  ],
  presets:[
    {name:'Host interruption',values:{}},
    {name:'Cold restart',values:{restore:'Cold restart'}},
    {name:'RAM bottleneck',values:{cores:9,memory:4,interval:3}},
    {name:'CPU overcommit',values:{cores:3,mode:'API first'}},
    {name:'Baseline',values:{fault:'No outage',cores:11}}
  ],
  run(p){
    const fault=Number(p.fault.split(' ')[1])||0, restore=p.restore==='Last snapshot'
    const simulate=retain=>virtualize(p.cores,p.memory,p.interval,fault,retain,p.mode==='API first'?'priority':'fair')
    const r=simulate(restore),alt=simulate(!restore)
    const saved=Math.abs(r.lost-alt.lost)
    const summary=fault?'Restoring snapshots preserves '+saved+' additional work units compared with cold restart. ':'No interruption occurred. Both recovery policies follow the same schedule. '
    return {
      metrics:[['Guests done',r.complete+'/4'],['Work lost',r.lost+' units'],['Peak RAM',r.maxRam+' GiB']],
      chart:{title:'Retained work by host tick',unit:'units',labels:r.history.map(x=>x.t),values:r.history.map(x=>x.done),secondary:alt.history.map(x=>x.done),primaryName:p.restore,secondaryName:restore?'Cold restart':'Last snapshot'},
      status:r.complete===4?'ok':r.complete===0?'error':'warn',
      headline:r.complete===4?'All four guests completed by tick '+Math.max(...r.jobs.map(j=>j.finish)):r.done+' of '+r.total+' work units retained',
      summary:summary+'The selected run accumulated '+r.waiting+' guest-ticks waiting for RAM. '+(r.complete===4?'All four outputs reached durable storage.':r.waiting?'Increase RAM to admit waiting guests.':'Add CPU capacity or reduce lost progress with more frequent snapshots.'),
      logs:[
        ['Admission','The guests request 10 GiB and up to 11 cores. Host capacity is '+p.memory+' GiB and '+p.cores+' cores.'],
        ['Checkpoint','Save replay positions every '+p.interval+' ticks.'],
        ...(fault?[['Tick '+fault,'The host paused. '+r.lost+' units must be repeated.'],['Tick '+(fault+2),p.restore+' resumed with '+r.retained+' units recovered in unfinished guests.']]:[]),
        ['Tick 40',r.done+' work units retained after '+r.outages+' outage ticks.']
      ],
      table:{headers:['Guest','RAM','vCPU cap','Work','Lost','Finish tick'],rows:r.jobs.map(j=>[j.id,j.ram+' GiB',j.limit,j.done+'/'+j.cost,j.lost,j.finish||'Pending'])},
      next:fault?'Set the interval to one tick and select Last snapshot. Compare lost work with cold restart.':'Inject a tick 13 outage to compare checkpoint recovery with cold restart.'
    }
  },
  tests:[
    ['Full capacity completes 218 work units in 21 ticks',()=>virtualize(11,10,5,0,true,'fair').history[20].done===218],
    ['An outage pauses dispatch for exactly two ticks',()=>virtualize(7,10,4,13,true,'fair').history.filter(x=>x.down&&x.ran===0).length===2],
    ['A checkpoint immediately before the outage preserves all work',()=>virtualize(7,10,4,13,true,'fair').lost===0],
    ['With five-tick snapshots, tick 13 loses two ticks of work',()=>virtualize(7,10,5,13,true,'fair').lost===14],
    ['Cold restart discards all 84 unfinished units at tick 13',()=>virtualize(7,10,5,13,false,'fair').lost===84],
    ['Four GiB admits the API guest first and queues the others',()=>virtualize(8,4,5,13,true,'fair').history[0].slots.join()==='4,0,0,0'],
    ['Fair rotation shares a single core across four guests',()=>virtualize(1,10,5,0,true,'fair').history[3].progress.join()==='1,1,1,1'],
    ['CPU and memory limits hold under 216 host configurations',()=>{
      for(let c=1;c<=12;c++) for(let m=4;m<=12;m++) for(const mode of ['fair','priority']){
        const r=virtualize(c,m,3,19,true,mode)
        if(r.history.some(x=>x.ran>c||x.used>m||x.slots.some((n,i)=>n>r.jobs[i].limit))||
          r.jobs.some(j=>j.cpu!==j.done+j.lost||j.done>j.cost))return false
      } return true
    }]
  ]
}

// Ten injectable state mutations on five guest images. The workflow for
// recovery enforces dependencies, permits a repair only after a matching
// probe, and checks whether the repair survives a reboot.
const images=[
  ['MercSearch', 'searchd', 3010, 1024, 125, 'A search cannot open the index.'],
  ['Mercalla Mail', 'maild', 3020, 640, 58, 'New messages remain queued.'],
  ['Book Studio', 'draftd', 3030, 768, 92, 'Draft sync is unavailable.'],
  ['Mercury Monitor', 'monitord', 3040, 512, 244, 'The hardware dashboard has stopped refreshing.'],
  ['Mercalla Files', 'filesd', 3050, 1536, 321, 'The team folder cannot save a file.']
]
const probes=['Startup chain','Storage checks','Service checks','Full audit']
const rules=[
  // Label, state key, probe number, proposed fix, inject, accepts, clue
  ['Boot slot','slot',0,'Select stable slot',s=>s.slot='empty',s=>s.slot==='stable','Firmware found an empty system slot.'],
  ['System image','image',0,'Restore system image',s=>s.image='truncated',s=>s.image==='verified','The loader rejected a truncated image.'],
  ['Mount mode','mount',1,'Restore data mount',s=>s.mount='offline',s=>s.mount==='read-write','The data mount did not attach.'],
  ['Journal','journal',1,'Replay journal',s=>s.journal='pending',s=>s.journal==='clean','The journal contains an outstanding commit.'],
  ['Free MiB','free',1,'Rotate cached logs',s=>s.free=6,s=>s.free>=128,'The working volume has less than 128 MiB free.'],
  ['Owner','owner',1,'Restore service owner',s=>s.owner='retired',s=>s.owner===s.service,'The data folder belongs to a retired account.'],
  ['Dependency','dep',2,'Start dependency',s=>s.dep='stopped',s=>s.dep==='running','The service manager is waiting on a dependency.'],
  ['Port','port',2,'Restore listener port',s=>s.port=s.expectedPort+1,s=>s.port===s.expectedPort,'The service is listening on the wrong port.'],
  ['RAM MiB','ram',2,'Restore memory quota',s=>s.ram=s.required/2,s=>s.ram>=s.required,'The process exceeds its memory quota.'],
  ['Revision','version',2,'Restore matching config',s=>s.version='legacy',s=>s.version===s.requiredVersion,'The configuration revision is incompatible.']
]
const actions=['Inspect only','Repair detected fault',...rules.map(r=>r[3])]
function recover(n,probe,action,save){
  const index=(n-1)%5, fault=(Math.floor((n-1)/5)+3*index)%10
  const [name,service,port,ram,records,symptom]=images[index]
  const gold={slot:'stable',image:'verified',mount:'read-write',journal:'clean',free:ram*2,owner:service,dep:'running',port,ram,
    version:'v'+(index+2),requiredVersion:'v'+(index+2),service,expectedPort:port,required:ram,records}
  const disk={...gold}
  rules[fault][4](disk)
  const initial={...disk}, runtime={...disk}
  const tested=rules.map(r=>probe===3||r[2]===probe)
  const detected=rules.findIndex((r,i)=>tested[i]&&!r[5](runtime))
  const choice=action===1?detected:action-2
  const applied=detected>=0 && choice===detected
  if(applied){
    const key=rules[choice][1]
    runtime[key]=gold[key]
    if(save) disk[key]=runtime[key]
  }
  function gates(s){
    const pass=rules.map(r=>r[5](s))
    const boot=pass.slice(0,2).every(Boolean)
    const volume=boot&&pass.slice(2,6).every(Boolean)
    const process=volume&&pass[6]&&pass[8]&&pass[9]
    const ready=process&&pass[7]&&s.records===records
    return [boot,volume,process,ready]
  }
  const checkpoints=[initial,runtime,disk].map(gates)
  return {name,service,symptom,initial,disk,runtime,gold,detected,tested,fault,applied,checkpoints,pass:checkpoints[2][3]}
}
const persist='Persist and reboot', temporary='Temporary and reboot'
const recovery={
  id:'recovery',title:'Mercalla system recovery',
  description:'Investigate 50 boot and service incidents, repair the affected setting and verify it survives a reboot.',
  theory:'Five synthetic system images each contain ten reproducible fault cases. A targeted probe or full audit reveals the affected setting. The model blocks mismatched repairs. Temporary changes expire at reboot. A successful recovery requires a healthy startup, a working endpoint and the original record count.',
  controls:[
    {key:'incident',label:'Incident number',min:1,max:50,step:1,unit:'',value:13},
    {key:'probe',label:'Diagnostic probe',options:probes,value:'Full audit'},
    {key:'action',label:'Recovery action',options:actions,value:'Repair detected fault'},
    {key:'save',label:'Write policy',options:[persist,temporary],value:persist}
  ],
  presets:[
    {name:'Verified restore',values:{}},
    {name:'Inspect boot',values:{incident:1,probe:'Startup chain',action:'Inspect only'}},
    {name:'Temporary fix',values:{incident:16,save:temporary}},
    {name:'Wrong remedy',values:{incident:36,action:'Replay journal'}},
    {name:'Targeted check',values:{incident:22,probe:'Service checks',action:'Restore listener port'}}
  ],
  run(p){
    const result=recover(p.incident,probes.indexOf(p.probe),actions.indexOf(p.action),p.save===persist)
    const {name,symptom,initial,disk,runtime,gold,detected,tested,applied,checkpoints,pass}=result
    const found=detected!==-1
    const rule=rules[detected]
    const stages=['Incident','Probe','Action','Reboot']
    const totals=checkpoints.map(s=>s.filter(Boolean).length)
    const verdict=!found?'The selected checks passed. Broaden the probe.':!applied?
      (p.action==='Inspect only'?'Inspection complete. No data changed.':'The proposed repair did not match the finding. No data changed.'):
      pass?'The endpoint responded after reboot. The original record count is intact.':'The runtime repair restored the service, but reboot reloaded the previous configuration.'
    const next=!found?'Run Full audit and compare the observed state with the reference image.':
      !applied?'Select “'+rule[3]+'” with the persistent write policy and repeat the test.':
      !pass?'Select Persist and reboot, then confirm all four gates pass after restart.':
      'Replay the same incident with a temporary change. Compare the endpoint before and after reboot.'
    return {
      metrics:[['Case','OS-'+String(p.incident).padStart(2,'0')],['Probes',tested.filter(Boolean).length+'/10'],['Reboot gates',totals[2]+'/4']],
      chart:{title:'Startup gates passed at each stage',unit:'gates',bars:true,labels:stages,values:[totals[0],totals[0],totals[1],totals[2]],secondary:[4,4,4,4],primaryName:'Observed',secondaryName:'Target'},
      status:pass?'ok':applied?'error':'warn',
      headline:name+(pass?' recovered':!found?' needs a broader probe':applied?' needs a persistent repair':' awaits repair'),
      summary:symptom+' '+(found?rule[6]+' ':'')+verdict,
      logs:[
        ['Intake',name+' · '+symptom],
        ['Probe',p.probe+' · '+(found?rule[0]+' differs from the reference.':'The tested values match the reference.')],
        ['Repair',applied?rule[3]+' · '+p.save+'.':'No repair applied.'],
        ['Endpoint',checkpoints[1][3]?'Service ready before reboot.':'Service unavailable before reboot.'],
        ['Reboot',pass?disk.records+' records visible through the restored endpoint.':'Readiness check blocked. '+next]
      ],
      table:{headers:['Check','Observed','Reference','After action','Reboot'],rows:rules.map(([label,key],i)=>[label,tested[i]?initial[key]:'Unprobed',gold[key],tested[i]?runtime[key]:'—',tested[i]?disk[key]:'—'])},
      next
    }
  },
  tests:[
    ['Fifty unique image and fault pairs',()=>new Set(Array.from({length:50},(_,i)=>{const r=recover(i+1,3,1,true);return r.service+r.fault})).size===50],
    ['Every initial incident blocks at least one startup gate',()=>Array.from({length:50},(_,i)=>recover(i+1,3,0,true)).every(x=>!x.checkpoints[0][3]&&!x.pass)],
    ['All 50 persistent repairs recover the endpoint and preserve record counts',()=>Array.from({length:50},(_,i)=>recover(i+1,3,1,true)).every(x=>x.pass&&x.disk.records===x.gold.records)],
    ['All 50 temporary repairs expire at reboot',()=>Array.from({length:50},(_,i)=>recover(i+1,3,1,false)).every(x=>x.checkpoints[1][3]&&!x.pass)],
    ['Only the matching remedy passes each of 500 choices',()=>{
      for(let i=1;i<=50;i++)for(let a=2;a<=11;a++){
        const r=recover(i,3,a,true)
        if(r.pass!==(a===r.fault+2))return false
      }return true
    }],
    ['Unrelated probes cannot authorize a repair',()=>!recover(1,2,1,true).applied],
    ['A boot slot repair leaves the application data intact',()=>recover(1,0,2,true).disk.records===125],
    ['A wrong listener port leaves the process running but blocks readiness',()=>recover(36,2,0,true).checkpoints[0].join()==='true,true,true,false']
  ]
}
globalThis.LABS.push(aurora,hypervisor,recovery)
})()

// ===== support.js =====
;
// Mercalla support exercises. All cases, users, networks, timing and checks are synthetic.
(() => {
  'use strict';
  const pad = n => String(n).padStart(3, '0');
  // Symptom, triage evidence, resolver action, team, verification, client update.
  const faults = [
    ['MercSearch', 'Empty search results', 'HTTP 200, configured true, results field omitted.', 'Validate provider reply', 'Search services', 'Retry with a known query and verify an explicit list.', 'The search result is inconclusive. We are checking the response before confirming a match count.'],
    ['Telemetry', 'Dashboard stopped updating', 'Source advances. Client age exceeds the 5 s window.', 'Resync data feed', 'Data operations', 'Confirm two new readings within five seconds of capture.', 'The display is behind. Please wait for a verified reading before relying on it.'],
    ['Book Studio', 'Draft save has no receipt', 'Write timeout followed by a conflict. Server revision matches the submission.', 'Reconcile versions', 'Application support', 'Match each submitted revision to the server and preserve later edits.', 'We are checking the saved copy. Keep your latest edits and avoid submitting twice.'],
    ['GlobalParcelTrack', 'Status message missing', 'A committed status event has a pending mail receipt.', 'Retry notification only', 'Messaging', 'Confirm one event and one accepted message per identifier.', 'The update was recorded. We will check the message separately so the update is not duplicated.'],
    ['BrittNet', 'Site names unavailable', 'Gateway reachable. Approved resolver returns no answer.', 'Restore name service', 'Network operations', 'Resolve the test host and open its status page from the affected segment.', 'The local connection is working. We are restoring access by site name.'],
    ['Mercalla OS', 'Print jobs delayed', 'Device reports ready. The print queue is paused.', 'Resume print queue', 'Endpoint services', 'Complete a test page and confirm queued jobs advance in order.', 'Your work is still in the queue. Please do not send another copy.'],
    ['Mercalla Drive', 'Uploads suspended', 'Storage quota reached. Existing documents can be opened.', 'Request quota extension', 'Storage operations', 'Verify the approved quota, upload a test file and read it back.', 'Existing files are available. We are requesting more space for new uploads.'],
    ['Mercalla Halo', 'Captions displaced', 'Anchor confidence below the display threshold. Text feed healthy.', 'Recalibrate anchor', 'Device support', 'Confirm alignment at two positions and suppression when tracking drops.', 'Please use the desktop display while we recheck caption alignment.'],
    ['MercMail', 'Shared folder unavailable', 'Sign-in succeeds. The assigned folder role differs from the approved role.', 'Reconcile access roles', 'Identity services', 'Check the approved folder opens and unrelated folders remain restricted.', 'We are checking the approved access settings for the shared folder. Your password is not needed.'],
    ['Animation Studios', 'Render jobs waiting', 'Jobs queued. Worker heartbeat expired. Checkpoints available.', 'Resume worker checkpoint', 'Compute operations', 'Confirm one output per job and compare it with the saved checkpoint.', 'Your last checkpoint is available. We are resuming the queue without resubmitting the work.']
  ];
  const impact = [
    ['Records', 1, true], ['Design', 2, false], ['Dispatch', 18, false],
    ['Field team', 44, false], ['Training', 90, true], ['Reception', 3, true],
    ['Planning', 9, true], ['Review board', 12, false], ['Warehouse', 86, false],
    ['Archive', 25, true]
  ];
  const priorities = ['P1', 'P2', 'P3', 'P4'];
  const limits = [15, 30, 60, 120];
  const deskActions = faults.map(row => row[3]);
  const updates = ['At intake', 'After diagnosis', 'On closure'];
  function ticket(id) {
    const family = (id - 1) % 10;
    const [group, people, workaround] = impact[(Math.floor((id - 1) / 10) + family * 3) % 10];
    const rank = !workaround && people >= 40 ? 0 : !workaround && people >= 10 ? 1 : !workaround || people >= 10 ? 2 : 3;
    const [service, issue, clue, fix, team, check, client] = faults[family];
    return {id, group, people, workaround, rank, service, issue, clue, fix, team, check, client};
  }
  // In the exercise, a mismatched intervention is stopped at a dry-run gate.
  function deskRun(p) {
    const t = ticket(p.case);
    const target = limits[t.rank], chosen = priorities.indexOf(p.priority);
    const matched = chosen === t.rank, action = p.action === t.fix;
    const intake = p.wait, diagnosis = intake + [3, 6, 10, 18][chosen] + (t.id % 4);
    const decision = diagnosis + 4 + Math.ceil(t.people / 10);
    const end = decision + (action ? 4 : 2);
    const reply = [intake, diagnosis, action ? end : null][updates.indexOf(p.contact)];
    const late = reply == null || reply > target;
    const sla = reply == null ? 'No reply' : late ? 'Late' : 'On time';
    const label = 'INC-' + pad(t.id);
    const need = priorities[t.rank];
    const scope = t.people + ' affected in ' + t.group + ' · ' + (t.workaround ? 'workaround available' : 'no workaround');
    const entries = [
      [0, 'Report', t.service + ' · ' + t.issue, scope],
      [intake, 'Triage', p.priority + ' selected', need + ' required · reply within ' + target + ' min'],
      [diagnosis, 'Evidence', t.clue, 'Route to ' + t.team],
      [decision, 'Action', p.action, action ? 'Matches runbook' : 'Blocked in simulation'],
      [end, action ? 'Verified' : 'Escalated', action ? t.check : t.fix, action ? 'Closure check passed' : 'Awaiting correct intervention']
    ];
    return {
      metrics: [['Affected', String(t.people)], ['First reply', reply == null ? 'None' : reply + ' min'], ['SLA', sla]],
      chart: {title: 'Elapsed time by stage', unit: 'min', bars: true, labels: ['Intake','Triage','Action',action ? 'Verify' : 'Refer'], values:[intake, diagnosis, decision, end], secondary:[target,target,target,target], secondaryName:'Reply limit', primaryName:'Elapsed'},
      status: !action ? 'error' : !matched || late ? 'warn' : 'ok',
      headline: label + ' · ' + (action ? matched && !late ? 'Resolution verified' : 'Resolved with a process gap' : 'Action held for review'),
      summary: t.service + ' · ' + t.issue + '. ' + scope + '. ' + t.clue + ' ' + (action ? 'The simulated check passed.' : 'Select “' + t.fix + '” and rerun.') + (!matched ? ' Use ' + need + ' for this impact.' : '') + (late ? ' Acknowledge within ' + target + ' min of the report.' : ''),
      logs: [
        ['Intake', label + ' · ' + scope],
        ['Evidence', t.clue],
        ['First reply', reply == null ? 'No acknowledgment sent. The case remains open.' : reply === end ? 'Sent at closure. ' + t.issue + ' · verification complete.' : t.client],
        ['Handoff', t.team + ' · ' + t.fix + '. ' + t.check],
        ['Outcome', action ? 'Verification complete. Ask the client to confirm normal operation.' : 'Dry run stopped. Keep the ticket open and send an interim update.']
      ],
      table: {headers: ['Minute','Stage','Observation','Decision'], rows:entries},
      next: action && matched && !late ? 'Delay acknowledgment until closure. Compare reply time with the target, then try a different incident.' : 'Set ' + need + ', choose “' + t.fix + '” and acknowledge at intake within ' + target + ' minutes.'
    };
  }
  const solvedDesk = id => ({case:id, wait:2, priority:priorities[ticket(id).rank], action:ticket(id).fix, contact:updates[0]});
  const every = (n, fn) => Array.from({length:n}, (_,i)=>i+1).every(fn);
  const desk = {
    id:'desk', title:'Enterprise service desk',
    description:'Triage 100 support tickets, choose a response and verify service recovery against a reply deadline.',
    theory:'Ten incident families combine with ten impact profiles. Without a workaround, 40+ affected users means P1, 10–39 means P2, and fewer means P3. With a workaround, 10+ means P3 and fewer means P4. First-reply limits are 15, 30, 60 and 120 minutes respectively. All tickets, timers and closure checks are simulated.',
    controls:[
      {key:'case',label:'Incident',min:1,max:100,step:1,unit:'',value:1},
      {key:'priority',label:'Triage priority',options:priorities,value:'P4'},
      {key:'action',label:'Intervention',options:deskActions,value:deskActions[0]},
      {key:'wait',label:'Queue delay',min:0,max:120,step:1,unit:'min',value:5},
      {key:'contact',label:'Client update',options:updates,value:'At intake'}
    ],
    presets:[{name:'Search validation',values:solvedDesk(1)}, {name:'Late acknowledgment',values:{...solvedDesk(2),contact:'On closure',wait:14}}, {name:'Draft conflict',values:{...solvedDesk(3),action:deskActions[1]}}, {name:'Mail recovery',values:solvedDesk(4)}],
    run:deskRun,
    tests:[
      ['100 distinct incident and impact pairs',()=>new Set(Array.from({length:100},(_,i)=>ticket(i+1).service+ticket(i+1).group)).size===100],
      ['All 100 tickets resolve with an appropriate response',()=>every(100,n=>deskRun(solvedDesk(n)).status==='ok')],
      ['Blocked interventions keep all 100 tickets open',()=>every(100,n=>deskRun({...solvedDesk(n), action:deskActions[n%10]}).status==='error')],
      ['44 affected without fallback requires P1',()=>ticket(2).rank===0],
      ['15 minutes meets the P1 reply deadline',()=>deskRun({...solvedDesk(2),wait:15}).status==='ok'],
      ['One minute past target triggers review',()=>deskRun({...solvedDesk(2),wait:16}).status==='warn'],
      ['Deferred replies stay unsent on an open case',()=>deskRun({...solvedDesk(2),contact:'On closure',action:deskActions[0]}).metrics[1][1]==='None'],
      ['Undertriage is flagged even after technical recovery',()=>deskRun({...solvedDesk(2),priority:'P4'}).status==='warn']
    ]
  };
  // Five sites, four access switches per site, 16 endpoints per switch.
  // Each path has six dependencies. Repair rewrites only the selected node.
  const sites = ['Atlas','Birch','Cedar','Delta','Ember'];
  const pathNames = ['Endpoint','Access switch','Gateway','Resolver','Uplink','App service'];
  const remedies = ['Reconnect client','Restore switch','Restore gateway','Restore DNS','Fail over uplink','Recover service'];
  const paths = Array.from({length:320},(_,i)=>{
    const branch = sites[Math.floor(i/64)];
    return ['PC-'+pad(i+1),branch+' SW'+(Math.floor(i/16)%4+1),branch+' GW',branch+' DNS',branch+' WAN','Service pool'];
  });
  function outage(n) {
    const type = (n-1)%6;
    const sample = Math.floor((n-1)/6)*64 + ((n*17)%64);
    return {sample, type, part:paths[sample][type]};
  }
  function networkRun(p){
    const fault=outage(p.outage), path=paths[fault.sample];
    const repair=path[remedies.indexOf(p.repair)];
    const losses=sites.map(()=>0), remaining=sites.map(()=>0);
    const rows=[];
    for (let i=0;i<paths.length;i+=16){
      const s=Math.floor(i/64), affected=paths.slice(i,i+16).filter(route=>route.includes(fault.part)).length;
      const residual=repair===fault.part ? 0 : affected;
      losses[s]+=affected; remaining[s]+=residual;
      rows.push([paths[i][1],paths[i][0]+' – '+paths[i+15][0],affected,affected-residual,residual]);
    }
    const sum=a=>a.reduce((x,y)=>x+y,0);
    const down=sum(losses), left=sum(remaining);
    const detect=p.interval*p.misses, recover=detect+90+fault.type*20+p.interval;
    const late=detect>60;
    const status=left?'error':late?'warn':'ok';
    return {
      metrics:[['Offline',String(down)],['Restored',String(down-left)],['Detection',detect+' s']],
      chart:{title:'Disconnected endpoints by site',unit:'nodes',primaryName:'At alert',secondaryName:'After action',bars:true,values:losses,secondary:remaining,labels:sites},
      status, headline: left ? 'Remediation missed the affected node' : late ? 'Service restored after a delayed alert' : 'All 320 client paths verified',
      summary:'Outage '+pad(p.outage)+' · '+path[0]+' reported a timeout. '+fault.part+' affects '+down+' client paths. '+(left ? 'The selected repair targeted '+repair+'. '+left+' paths still need recovery.' : 'All paths responded at '+recover+' s.')+(late?' Detection exceeded the 60 s target.':''),
      logs:[['Detection',p.misses+' consecutive misses at '+p.interval+' s intervals.'],...path.map((node,i)=>[pathNames[i],node+' · '+(i===fault.type?'independent check timed out':'independent check passed')]),['Verification',(320-left)+' of 320 paths reachable.']],
      table:{headers:['Switch','Client range','Offline','Recovered','Remaining'],rows},
      next:left?'Use “'+remedies[fault.type]+'” for the failed dependency and verify the remaining count.':late?'Reduce the probe interval or missed probe threshold to detect this incident within 60 seconds.':'Compare a single switch outage with a shared service outage. Identify the smallest repair that restores all paths.'
    };
  }
  const net=(n)=>({outage:n,repair:remedies[(n-1)%6],interval:15,misses:3});
  const network={
    id:'network',title:'Network operations',
    description:'Locate 30 simulated outages across five sites and 320 clients. Restore the affected dependency.',
    theory:'Each of 30 exercises starts at a different incident or reporting site. Independent probes isolate client, switch, gateway, DNS, uplink and shared service faults. The model counts blocked paths, then tests every path again after the selected action. Detection starts one probe interval after the fault and repair delays are synthetic.',
    controls:[
      {key:'outage',label:'Outage',min:1,max:30,step:1,unit:'',value:14},
      {key:'interval',label:'Probe interval',min:5,max:60,step:5,unit:'s',value:15},
      {key:'misses',label:'Missed probes',min:1,max:5,step:1,unit:'',value:3},
      {key:'repair',label:'Recovery action',options:remedies,value:remedies[1]}
    ],
    presets:[{name:'Switch recovery',values:net(14)},{name:'DNS incident',values:{...net(10),repair:remedies[4]}},{name:'Fleet alert',values:{...net(30),interval:30}},{name:'Single device',values:net(1)}],
    run:networkRun,
    tests:[
      ['320 distinct endpoint paths',()=>new Set(paths.map(p=>p[0])).size===320],
      ['All 30 fault paths recover',()=>every(30,n=>networkRun(net(n)).status==='ok')],
      ['Incorrect action cannot restore the path',()=>every(30,n=>networkRun({...net(n),repair:remedies[n%6]}).status==='error')],
      ['Switch isolation affects 16 clients',()=>networkRun(net(2)).metrics[0][1]==='16'],
      ['Branch resolver affects 64 clients',()=>networkRun(net(4)).metrics[0][1]==='64'],
      ['Shared service covers all five sites',()=>networkRun(net(6)).chart.values.every(v=>v===64)],
      ['Detection at 60 seconds is within target',()=>networkRun({...net(3),interval:20}).status==='ok'],
      ['Delay above target reported separately',()=>networkRun({...net(3),interval:25}).status==='warn']
    ]
  };
  const help = [
    ['No meeting sound','The connection works. Audio is routed to an unplugged headset.','Choose built-in speakers','Play the test tone.','The sound should now come from your speakers. Can you hear the test tone?'],
    ['Tiny document text','Only the document view is at 40%. Other apps look normal.','Reset document zoom','Reopen the document and check text size.','I adjusted the view without changing the file. Can you read this page comfortably?'],
    ['Video call freezes','Video stalls when a large background upload begins. Audio stays clear.','Pause the upload','Check the call during a short upload pause.','Please check the picture now. Resume the upload after the meeting.'],
    ['Calendar time shifted','The device clock agrees with local time. The calendar uses another zone.','Match calendar zone','Compare a known appointment against local time.','The calendar now follows local time. Does the appointment match your invitation?'],
    ['Printer unreachable','The selected printer is offline. A second approved local printer is ready.','Select ready printer','Send one non-sensitive test page.','Can you confirm that the test page arrived at the selected printer?'],
    ['Notifications silent','The app can send alerts. Scheduled focus mode is active.','Adjust focus schedule','Send a test reminder with permission.','Please check for the reminder. You can restore quiet hours after testing.'],
    ['Camera shows black','The camera preview opens. Its physical privacy cover is closed.','Check camera cover','Check the local preview without joining a call.','If you want video, slide the cover open. Close it again when you finish.'],
    ['File opens read-only','The document is a published template. A local copy is permitted.','Create a working copy','Save a change to the copy, keeping the template intact.','Can you reopen the copy and see your change? The original template stays intact.']
  ];
  const permission=['Guided steps approved','Information only'];
  const responses=['Check confirmed','Needs clearer steps','Issue persists','Awaiting reply'];
  function communityRun(p){
    const [issue,clue,fix,verify,reply]=help[p.request-1];
    const allowed=p.permission===permission[0], matched=p.guide===fix;
    const applied=allowed&&matched, confirmed=applied&&p.feedback===responses[0];
    const feedback=applied?p.feedback:'Not requested';
    const status=confirmed?'ok':allowed&&!matched?'error':'warn';
    const action=!allowed?'Offer a written guide and ask permission before making a change.':!matched?'Review the symptom and choose “'+fix+'”.':confirmed?'Record the confirmed check and close the practice case.':feedback===responses[1]?'Send one step at a time, then repeat the check.':feedback===responses[2]?'Escalate with the symptom, attempted step and test result.':'Leave the case open until the user confirms the outcome.';
    const gates=[true,allowed,applied,confirmed];
    const labels=['Intake','Consent','Guide','Confirm'];
    const notes=[clue,p.permission,allowed?p.guide:'No action taken',feedback];
    return {
      metrics:[['Practice ID','C-'+pad(p.request)],['Steps met',gates.filter(Boolean).length+'/4'],['Case',confirmed?'Closed':'Open']],
      chart:{title:'Completed support steps',bars:true,unit:'steps',values:gates.map((_,i)=>gates.slice(0,i+1).filter(Boolean).length),labels},
      headline:issue+' · '+(confirmed?'Confirmed':'Follow-up needed'),status,
      summary:'Practice only. '+clue+' '+action,
      logs:[['Request',issue],['Evidence',clue],['Client note',applied?reply:allowed?'Let me check the symptom before suggesting a change.':'I can explain the options first. Would you like guided steps?'],['Handoff',action]],
      table:{headers:['Stage','Observation','Status'],rows:labels.map((l,i)=>[l,notes[i],gates[i]?'Met':i>0&&!gates[i-1]?'Waiting':'Open'])},
      next:confirmed?'Try “Issue persists” and compare the escalation note with a confirmed closure.':action+(applied?' '+verify:'')
    };
  }
  const guide=n=>({request:n,permission:permission[0],guide:help[n-1][2],feedback:responses[0]});
  const community={
    id:'community',title:'Community tech support',
    description:'Practice accessible, consent-based troubleshooting with eight synthetic requests and four feedback paths.',
    theory:'This exercise uses fictional cases. Choose a request, confirm permission and match a guide to the evidence. Simulated feedback is eligible only after a matching intervention. A case closes only after a successful user check. No messages are sent or real satisfaction scores collected.',
    controls:[
      {key:'request',label:'Practice request',min:1,max:help.length,step:1,unit:'',value:1},
      {key:'permission',label:'Permission',options:permission,value:permission[0]},
      {key:'guide',label:'Suggested step',options:help.map(a=>a[2]),value:help[0][2]},
      {key:'feedback',label:'Simulated feedback',options:responses,value:responses[0]}
    ],
    presets:[{name:'Audio restored',values:guide(1)},{name:'Written guidance',values:{...guide(2),feedback:responses[1]}},{name:'Route to specialist',values:{...guide(3),feedback:responses[2]}},{name:'Information only',values:{...guide(7),permission:permission[1]}}],
    run:communityRun,
    tests:[
      ['Every matching guide closes on confirmation',()=>every(8,n=>communityRun(guide(n)).status==='ok')],
      ['No permission means no change',()=>every(8,n=>communityRun({...guide(n),permission:permission[1]}).metrics[1][1]==='1/4')],
      ['Mismatched guides do not accept confirmation',()=>every(8,n=>communityRun({...guide(n),guide:help[n%8][2]}).status==='error')],
      ['A request for clarity keeps the case active',()=>communityRun({...guide(3),feedback:responses[1]}).next.includes('one step')],
      ['Persistent symptoms trigger escalation',()=>communityRun({...guide(6),feedback:responses[2]}).next.includes('Escalate')],
      ['Silence never implies success',()=>every(8,n=>communityRun({...guide(n),feedback:responses[3]}).metrics[2][1]==='Open')]
    ]
  };
  globalThis.LABS.push(desk,network,community);
})();

// ===== teams.js =====
;
// Tabletop exercises, local only. No live reviewers, approvals, or external messages.
(() => {
'use strict';
const all = globalThis.LABS;
function simulate(id, params = {}) {
  const lab = all.find(a=>a.id === id);
  return lab.run({...Object.fromEntries(lab.controls.map(c=>[c.key,c.value])), ...params});
}
const choose = (key,label,options,value=options[0]) => ({key,label,options,value});
const range = (key,label,min,max,value,unit='')=>({key,label,min,max,value,step:1,unit});
const preset = (name,values={})=>({name,values});
const tasks = [
  ['Specify telemetry schema', 2, []], ['Write fixtures', 3, [0]], ['Build sensor adapter', 5, [0]],
  ['Validate traces', 3, [1,2]], ['Document recovery', 2, [2]], ['Package baseline', 2, [3,4]],
  ['Add recovery probe', 4, [5]],['Test restart', 3, [6]],['Write release notes', 2, [6]],['Package update', 1,[7,8]]
];
const team = {
  id:'team',title:'Open source engineering',description:'Plan two releases, assign work and see how code review affects delivery across two sprints.',
  theory:'A contributor spends one work point per day on one issue. Reviewers process completed changes at the end of each day. A reviewed dependency unlocks its dependents the next day. The simulated review pool is separate from the authors. Two ten-day sprints cover two milestones.',
  controls:[range('authors','Contributors',1,5,3),range('reviews','Daily review slots',0,4,2),choose('style','Assignment order',['Longest first','Issue order']),choose('rework','Review feedback',['Changes requested','First pass'])],
  presets:[preset('Two sprints'),preset('No reviewers',{reviews:0}),preset('Solo queue',{authors:1,reviews:1}),preset('Clean review',{rework:'First pass',reviews:4})],
  run({authors,reviews,style,rework}){
    let jobs=tasks.map(([name,n,deps],i)=>({name,n,deps,i,author:0,complete:0,changes:0}));
    let remaining=[],waiting=[],logs=[],q=[];
    for(let day=1;day<=20;day++){
      const ready=jobs.filter(j=>!j.complete && j.n>0 && !j.author && j.deps.every(k=>jobs[k].complete));
      if(style==='Longest first') ready.sort((a,b)=>b.n-a.n);
      for(let a=1;a<=authors;a++){
        let j=jobs.find(j=>j.author===a && j.n>0);
        if(!j) {j=ready.shift();if(j) j.author=a}
        if(j && --j.n===0) q.push(j);
      }
      for(let job of q.splice(0,reviews)){
        if(rework==='Changes requested' && [2,6].includes(job.i) && !job.changes) {
          job.n=1; job.author=0;job.changes++;
          logs.push(['Day '+day,job.name+' needs one revision before merging.']);
        } else {
          job.complete=day;
          if([5,9].includes(job.i))logs.push(['Day '+day,job.name+' accepted after its dependencies merged.']);
        }
      }
      remaining.push(jobs.filter(j=>!j.complete).length);waiting.push(q.length);
      if(day%10===0) logs.push(['Sprint '+day/10,remaining.at(-1)+' open issues, including '+q.length+' ready for review.']);
    }
    const released=[jobs[5],jobs[9]].filter(j=>j.complete).length;
    return {metrics:[['Merged',(10-remaining[19])+'/10'],['Releases',released+'/2'],['In review',String(q.length)]],
      chart:{title:'Delivery over 20 days',values:remaining,secondary:waiting,primaryName:'Open',secondaryName:'Review queue',unit:'issues',labels:remaining.map((_,i)=>'D'+(i+1))},
      status:released===2?'ok':reviews?'warn':'error',headline:released===2?'Both milestones passed review':reviews?'Delivery exceeds the sprint window':'No review capacity',
      summary:released===2?'The team completed the second release on day '+jobs[9].complete+'. Each change cleared its dependencies and review.':reviews?'Inspect the earliest open dependency. Increase author capacity or clear the review queue before starting more work.':'The first change is queued. Allocate a reviewer to unblock its dependents.',
      logs:[['Planning',authors+' authors and '+reviews+' daily reviews across two milestones.'],...logs],
      table:{headers:['Issue','Work','Depends on','Author','Revisions','Merged'],rows:jobs.map(j=>['#'+(j.i+1),j.name,j.deps.map(n=>'#'+(n+1)).join(', ')||'—',j.author?'Dev '+j.author:'—',j.changes,j.complete?'Day '+j.complete:'Open'])},
      next:'Compare a solo sprint with three contributors. In the repository, open a real issue for the first bottleneck and request a peer review.'};
  },
  tests:[
    ['No review means no merge',()=>simulate('team',{reviews:0}).metrics[0][1]==='0/10'],
    ['A single author cannot complete 27 points in 20 days',()=>simulate('team',{authors:1}).status==='warn'],
    ['Clean run completes two releases',()=>simulate('team',{rework:'First pass'}).metrics[1][1]==='2/2'],
    ['Every merged change follows all dependencies',()=>{let r=simulate('team').table.rows;return r.every((v,i)=>v[5]==='Open'||tasks[i][2].every(k=>Number(r[k][5].split(' ')[1])<Number(v[5].split(' ')[1])))}],
    ['Requested revisions are tracked separately',()=>simulate('team').table.rows.filter(r=>r[4]===1).length===2],
    ['Open issue count never increases',()=>simulate('team').chart.values.every((x,i,a)=>!i||a[i-1]>=x)]
  ]
};
const cases=[
  ['GPU cooling','Compute','Restore cooling','Airflow and power stable','thermal',{fault:'Fan offline',load:100,ambient:38},{fault:'Healthy',load:85,fan:100}],
  ['Branch connectivity','Network','Restore connectivity','Client paths restored','network',{outage:14,repair:'Observe'},{outage:14,repair:'Restore switch'}],
  ['Draft sync','Systems','Repair startup','Reboot checks clear','recovery',{incident:13,save:'Volatile'},{}],
  ['Stale readings','Data','Resync feed','Two readings within tolerance','desk',{case:2,priority:'P1',action:'Validate provider reply'},{case:2,priority:'P1',action:'Resync data feed'}],
  ['Guest capacity','Platform','Allocate memory','Four guests completed','hypervisor',{memory:4},{memory:10}]
];
// Use actual control values from the dependent simulations.
cases[1][5].repair=all.find(x=>x.id==='network').controls.find(c=>c.key==='repair').options.find(x=>x!=='Restore switch');
cases[2][5].save=all.find(x=>x.id==='recovery').controls.find(c=>c.key==='save').options[1];
const command={
  id:'command',title:'Incident command center',description:'Coordinate five teams through a service incident. Choose a remedy, verify recovery and brief the client.',
  theory:'Each drill runs another lab in a fault configuration, then reruns it with the intervention. Dispatch takes two minutes, mitigation six, and verification four. The exercise requires an update within 15 minutes and an independent check before closure. Role handoffs are simulated.',
  controls:[choose('event','Incident',cases.map(r=>r[0])),choose('fix','Team action',cases.map(r=>r[2])),range('delay','Response delay',0,35,3,' min'),choose('client','First update',['At dispatch','After recovery','None']),choose('verify','Closure test',['Independent check','Skip check'])],
  presets:cases.map(c=>preset(c[0],{event:c[0],fix:c[2]})).concat(preset('Misrouted',{fix:cases[3][2]})),
  run(p){
    const [,owner,fix,check,id,fault,solution]=cases.find(c=>p.event===c[0]);
    const before=simulate(id,fault),after=simulate(id,fix===p.fix?solution:fault);
    const success=p.fix===fix && after.status==='ok',verified=p.verify==='Independent check'&&success;
    const timeline=[0,p.delay,p.delay+2,p.delay+8,p.delay+12];
    const first=p.client==='At dispatch'?timeline[2]:p.client==='After recovery'&&verified?timeline[4]:null;
    const ok=verified&&first!==null&&first<=15;
    const rows=[
      ['Monitor',0,before.headline],['Commander',timeline[1],'Assign to '+owner],['Lead',timeline[2],p.fix],['Engineer',timeline[3],after.headline],['Verifier',timeline[4],verified?check:'Keep incident open'],
      ['Client',first??'—',first===null?'Update pending':first===timeline[2]?'We are investigating the service alert.':'Service recovery verified.']
    ];
    return {metrics:[['Owner',owner],['First update',first===null?'Pending':first+' min'],['Recovery',verified?timeline[4]+' min':'Open']],
      chart:{title:'Elapsed time by handoff',labels:['Alert','Triage','Route','Repair','Verify'],values:timeline,bars:true,unit:'min'},
      status:ok?'ok':!success?'error':'warn',headline:ok?'Recovery and communication verified':!success?'Change did not restore service':!verified?'Verification required':'Service restored, update target missed',
      summary:before.headline+'. '+(!success?'Route to '+owner+' and select “'+fix+'”.':!verified?'Ask the verifier to check the restored state before closing.':check+'. '+(ok?'The response met the 15-minute target.':'Send the first client update at dispatch within 15 minutes.')),
      logs:rows.map(([role,time,s])=>[role,(time==='—'?'Pending':time+' min')+' · '+s]),
      table:{headers:['Metric', 'Initial model','After action'],rows:before.metrics.map(([k,v],i)=>[k,v,after.metrics[i][1]])},
      next:'Repeat the drill with another action. Document the handoff and explain the closure decision to a client in one sentence.'}
  }, tests:[
    ...cases.map(([event,,fix])=>[event+' has a verified recovery path',()=>simulate('command',{event,fix}).status==='ok']),
    ['Mismatched remedy prevents closure',()=>simulate('command',{fix:cases[1][2]}).status==='error'],
    ['Skipped verification leaves ticket open',()=>simulate('command',{verify:'Skip check'}).metrics[2][1]==='Open'],
    ['Late contact prevents a clean result',()=>simulate('command',{delay:14}).status==='warn']
  ]
};
const proposals=[
 ['Sensor failover','One missing sample must not look like a safe temperature.',2,90,'Show an unknown state and compare an independent sensor.'],
 ['Checkpoint restore','Recovery must preserve the last committed revision.',2,95,'Test a restart at every write boundary and compare the committed state.'],
 ['Status summaries','Only verified data can reach the summary.',1,80,'Add a case for a missing provider field.'],
 ['Access roles','Restrict edit rights to the assigned role.',3,100,'Test both allowed and denied operations for each role.'],
 ['Alert routing','Notify one owner per event.',2,90,'Replay one identifier twice and verify a single alert.']
];
const review={
  id:'review',title:'Engineering design review',description:'Assess five design proposals against acceptance criteria, reviewer feedback and rollback evidence.',
  theory:'Each proposal has its own test coverage target and peer quorum. Release requires sufficient reviewers, no unresolved comments, adequate coverage and a tested rollback. These are practice rules, not external standards. Simulated approvals are not peer endorsements.',
  controls:[choose('plan','Proposal',proposals.map(p=>p[0])),range('count','Peer approvals',0,4,2),range('open','Unresolved comments',0,6,1),range('coverage','Test coverage',0,100,94,'%'),choose('rollback','Rollback',['Verified','Missing'])],
  presets:[preset('Revision required'),preset('Approved',{open:0}),preset('Access audit',{plan:'Access roles',count:3,coverage:100,open:0}),preset('Recovery gap',{rollback:'Missing',open:0})],
  run(p){
    const [name,goal,n,t,advice]=proposals.find(c=>c[0]===p.plan);
    const checks=[['Approvals',p.count,n+' or more',p.count>=n,'Request another independent review.'],['Comments',p.open,'0',p.open===0,'Resolve the remaining comments.'],['Coverage',p.coverage+'%',t+'% or more',p.coverage>=t,advice],['Rollback',p.rollback,'Verified',p.rollback==='Verified','Rehearse and record the rollback.']];
    const blocked=checks.filter(c=>!c[3]),ok=!blocked.length;
    return {metrics:[['Checks',(4-blocked.length)+'/4'],['Reviewers',p.count+'/'+n],['Coverage gap',Math.max(0,t-p.coverage)+' pp']],
      status:ok?'ok':'warn',headline:ok?'Eligible for a simulated release':'Revision requested',
      summary:goal+' '+(ok?'All four gates passed. Include the review record in the release notes.':blocked.map(c=>c[4]).join(' ')),
      chart:{title:'Readiness by requirement',values:[Math.min(100,Math.round(100*p.count/n)),p.open?0:100,Math.min(100,Math.floor(100*p.coverage/t)),p.rollback==='Verified'?100:0],unit:'%',labels:checks.map(c=>c[0]),bars:true},
      logs:[['Proposal',name+' · '+goal],['Test plan',advice],['Review',blocked.length+' blocking checks.'],['Decision',ok?'Accept for simulated release.':'Return to author for revision.']],
      table:{headers:['Gate','Observed','Target','Outcome'],rows:checks.map(c=>[...c.slice(0,3),c[3]?'Pass':'Hold'])},next:'Write a decision record with one tradeoff and a rollback condition. Use the repository template to ask a real peer for feedback.'}
  },tests:[
    ...proposals.map(([plan,,count,coverage])=>[plan+' passes at the exact threshold',()=>simulate('review',{plan,count,coverage,open:0}).status==='ok']),
    ['Outstanding comments hold release',()=>simulate('review').status==='warn'],
    ['Rollback evidence is mandatory',()=>simulate('review',{open:0,rollback:'Missing'}).status==='warn'],
    ['Quorum cannot be replaced by test coverage',()=>simulate('review',{count:0,coverage:100,open:0}).status==='warn']
  ]
};
all.push(team,command,review);
})();

// ===== shared.js =====
;
// Used by both the browser and the Node test runner.
(() => {
  const labs=globalThis.LABS;
  function defaults(lab,index=0) {
    return Object.assign(Object.fromEntries(lab.controls.map(c=>[c.key,c.value])),lab.presets[index].values);
  }
  function check([name,fn]) {
    try {
      const ok=fn()===true;
      return {name,ok,reason:ok?'':'Assertion returned false'};
    } catch(e) { return {name,ok:false,reason:String(e.message)} }
  }
  function verify(lab) {
    return lab.tests.map(check);
  }
  globalThis.Mercalla={defaults,check,verify,total:labs.reduce((n,m)=>n+m.tests.length,0)};
})();

// ===== challenges.js =====
;
// One constrained exercise per model. A decision is checked against actual
// simulation output. Saving an attempt is separate from running the test suite.
(() => {
'use strict';
const value=(o,i)=>o.metrics[i][1];
const number=(o,i)=>parseFloat(value(o,i));
const good=(_,o)=>o.status==='ok';
const tasks={
  thermal:['Blocked intake','Restore airflow under load',
    ['Keep 98% load at 32 °C.',p=>p.load===98&&p.ambient===32],
    ['Keep the fan at or below 90%.',p=>p.fan<=90],
    ['Finish below 85 °C peak with zero throttling.',(p,o)=>good(p,o)&&number(o,0)<85&&number(o,2)===0]],
  fpga:['Backpressure','Meet the receiver deadline',
    ['Keep seed 42 with no trace reset.',p=>p.seed===42&&p.reset==='None'],
    ['Allow at least 20 wait cycles.',p=>p.stall>=20],
    ['Retire by edge 220 and pass all 10,000 transfers.',(_,o)=>o.table.rows.at(-1)[0]<=220&&value(o,0)==='10,000'&&number(o,2)===0]],
  ecc:['Single error','Verify a boundary fault',
    ['Keep the mixed payload.',p=>p.pattern==='Mixed'],
    ['Flip bit 39 and wrap to bit 1.',p=>p.position===39&&p.offset===1&&p.fault==='Two bits'],
    ['Withhold the damaged word and detect every pair.',(_,o)=>o.table.rows.every(r=>r.at(-1)==='Held')&&value(o,2)==='741/741']],
  aurora:['Permission audit','Protect code under memory pressure',
    ['Use round robin with a two-tick slice.',p=>p.policy==='Round robin'&&p.quantum===2],
    ['Use at most eight frames and incur at most 19 page faults.',(p,o)=>p.frames<=8&&number(o,1)<=19],
    ['Deny all four writes to code pages.',(_,o)=>value(o,2)==='4/4']],
  hypervisor:['Cold restart','Recover four guests without expanding the host',
    ['Keep the tick 13 outage, seven cores and 10 GiB of RAM.',p=>p.fault==='Tick 13'&&p.cores===7&&p.memory===10],
    ['Space snapshots at least five ticks apart.',p=>p.interval>=5],
    ['Complete all four guests and lose at most 14 work units.',(_,o)=>value(o,0)==='4/4'&&number(o,1)<=14]],
  recovery:['Temporary fix','Preserve the search index across reboot',
    ['Keep incident 16 and audit the full system.',p=>p.incident===16&&p.probe==='Full audit'],
    ['Select the specific repair identified in the journal.',p=>p.action==='Replay journal'],
    ['Pass all four reboot checks.',(_,o)=>value(o,2)==='4/4']],
  desk:['Late acknowledgment','Restore the feed and meet the response deadline',
    ['Keep incident 2 and the 14-minute queue delay.',p=>p.case===2&&p.wait===14],
    ['Send the first update within 15 minutes.',(_,o)=>number(o,1)<=15],
    ['Choose the correct priority and verify service.',good]],
  network:['DNS incident','Restore service to the branch',
    ['Keep outage 10 and require at least three missed probes.',p=>p.outage===10&&p.misses>=3],
    ['Detect the outage within 30 seconds.',(_,o)=>number(o,2)<=30],
    ['Restore all 64 affected client paths.',(_,o)=>number(o,1)===64]],
  community:['Written guidance','Close the accessibility request with consent',
    ['Stay on request 2 and obtain permission for guided steps.',p=>p.request===2&&p.permission==='Guided steps approved'],
    ['Correct the document view without touching other apps.',p=>p.guide==='Reset document zoom'],
    ['Model a successful user check before closure.',good]],
  team:['No reviewers','Ship two releases within the review budget',
    ['Keep three contributors.',p=>p.authors===3],
    ['Use at most two daily review slots.',p=>p.reviews<=2],
    ['Model a review path that merges ten changes and ships both releases.',(_,o)=>value(o,0)==='10/10'&&value(o,1)==='2/2']],
  command:['Misrouted','Recover cooling and keep the client informed',
    ['Keep the GPU cooling incident and three-minute response delay.',p=>p.event==='GPU cooling'&&p.delay===3],
    ['Provide an initial client update within five minutes.',(_,o)=>number(o,1)<=5],
    ['Verify recovery independently by minute 15.',(p,o)=>good(p,o)&&p.verify==='Independent check'&&number(o,2)<=15]],
  review:['Recovery gap','Decide whether to release sensor failover',
    ['Retain the sensor failover proposal and its two reviewers.',p=>p.plan==='Sensor failover'&&p.count===2],
    ['Keep test coverage at 94% and address every comment.',p=>p.coverage===94&&p.open===0],
    ['Supply rollback evidence and pass all four release checks.',(_,o)=>value(o,0)==='4/4']]
};
for(const m of globalThis.LABS){
 const [start,title,...requirements]=tasks[m.id];
 const index=m.presets.findIndex(x=>x.name===start);
 if(index<0)throw Error('Missing starting scenario for '+m.id);
 m.challenge={title,index,requirements:requirements.map(x=>x[0]),
   grade:(p,o)=>requirements.map(([,pass])=>pass(p,o)===true)};
}
})();

;// ===== Reproduce model tests and acceptance decisions =====
const checks=LABS.flatMap(lab=>Mercalla.verify(lab));
assert.equal(checks.length,91);
assert(checks.every(c=>c.ok),'At least one regression check failed');
console.log('PASS',checks.length,'model checks');
const changes={
 thermal:{fault:'Healthy',fan:90}, fpga:{stall:24},
 ecc:{fault:'Two bits',position:39,offset:1}, aurora:{guard:'Read only',frames:7},
 hypervisor:{restore:'Last snapshot'}, recovery:{action:'Replay journal',save:'Persist and reboot'},
 desk:{contact:'At intake'},network:{repair:'Restore DNS',interval:10},community:{feedback:'Check confirmed'},
 team:{reviews:2,rework:'First pass'},command:{fix:'Restore cooling'},review:{rollback:'Verified'}
};
function run(m,p){
 assert.deepEqual(Object.keys(p).sort(),m.controls.map(c=>c.key).sort());
 for(const c of m.controls){
  const x=p[c.key];
  assert(c.options?c.options.includes(x):x>=c.min&&x<=c.max&&(x-c.min)%c.step===0,c.key);
 }
 const out=m.run({...p});
 assert.deepEqual(out,m.run({...p}),'Trace changed on replay of '+m.id);
 const results=m.challenge.grade(p,out);
 assert.equal(results.length,3);
 return {input:p,criteria:results,metrics:Object.fromEntries(out.metrics),status:out.status,headline:out.headline,summary:out.summary,events:out.logs,trace:out.table};
}
const records=LABS.map(m=>{
 const c=m.challenge, start=Mercalla.defaults(m,c.index);
 const before=run(m,start),after=run(m,{...start,...changes[m.id]});
 assert(before.criteria.includes(false));assert.deepEqual(after.criteria,[true,true,true]);
 console.log(m.id, Object.values(before.metrics).join(', '),'->',Object.values(after.metrics).join(', '),after.headline);
 return {id:m.id,project:m.title,task:c.title,preset:m.presets[c.index].name,requirements:c.requirements,changes:changes[m.id],before,after};
});
assert.equal(records.length,12);
const sweep=(id,key,settings)=>{
 const lab=LABS.find(l=>l.id===id),base=records.find(x=>x.id===id).after.input;
 return settings.map(x=>{
  const r=run(lab,{...base,[key]:x});
  return {[key]:x,passed:r.criteria.every(Boolean),metrics:r.metrics};
 });
};
const sensitivity={
 thermal:sweep('thermal','fan',Array.from({length:91},(_,i)=>i)),
 hypervisor:sweep('hypervisor','interval',Array.from({length:12},(_,i)=>i+5)),
 aurora:sweep('aurora','frames',Array.from({length:8},(_,i)=>i+1)),
 fpga:sweep('fpga','stall',[19,20,21,22,23,24,25]),
 network:sweep('network','interval',[5,10,15,20]),
 team:sweep('team','reviews',[0,1,2])
};
assert.equal(sensitivity.thermal.find(x=>x.passed).fan,84);
assert.deepEqual(sensitivity.fpga.filter(r=>r.passed).map(r=>r.stall),[20,21,22,23,24]);
assert.equal(sensitivity.aurora.find(r=>r.passed).frames,5);
assert.deepEqual(sensitivity.hypervisor.filter(r=>r.passed).map(r=>r.interval),[5,6,10,11,12]);
const meta={scope:'Automated software simulations. Inputs and outcomes are synthetic.',challenges:records.length,criteria:records.flatMap(x=>x.after.criteria).filter(Boolean).length,sensitivityRuns:Object.values(sensitivity).flat().length};
console.log(meta);
const snapshot=path.join(__dirname,'mercalla-results.json');
const output={meta,records,sensitivity};
assert.deepEqual(output,JSON.parse(fs.readFileSync(snapshot,'utf8')),'Evidence mismatch');
console.log('PASS. All 12 challenges, 36 criteria and 125 parameter variations reproduced.');
