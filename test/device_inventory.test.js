const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { deviceRow, storeInventory } = require('../lib/device_inventory');

test('the settings panel reads only this Tuya child and separates device and known gateway addresses', async t => {
  const root = await fs.mkdtemp(join(tmpdir(), 'tuya-info-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const secret = 'fixture-do-not-send';
  const id = '90071992547409931234';
  const block = { platform:'TuyaPlatform', _bridge:{username:'02:00:00:00:00:07'},
    options:{accessId:secret, username:'fixture', password:secret, disabledDevice:[{id:'configured-only'}]} };
  const data = [
    {id:'gateway',name:'Gateway',ip:'2001:db8::2',mac:'AA-BB-CC-DD-EE-FF',local_key:secret},
    {id,name:'Same',sub:true,gateway_id:'gateway',ip:'2001:db8::2',mac:'INVALID',token:secret},
    {id:'direct',name:'Same',ip:'192.0.2.3',mac:'001122334455',online:false},
    {id:'invalid',name:'Invalid',ip:'http://secret',mac:'invalid'},
  ];
  const write = (file, data) => fs.writeFile(file,JSON.stringify(data));
  await write(join(root,'config.json'),{platforms:[block]});
  await storeInventory(root,block,data.map(deviceRow));
  await storeInventory(root,block,data.map(device => deviceRow(device.id === 'direct'
    ? {...device,ip:'',mac:'',online:false} : device)));
  await storeInventory(root,{...block,options:{username:'other'}},[{id:'other-account'}]);
  await fs.mkdir(join(root,'accessories'));
  const cached = {platform:'TuyaPlatform',plugin:'@linanw/homebridge-tuya-platform',displayName:'Old cached',context:{deviceId:'legacy',token:secret}};
  await write(join(root,'accessories/cachedAccessories.020000000007'),[cached,{...cached,plugin:'someone-else',context:{deviceId:'other'}}]);
  await write(join(root,'accessories/cachedAccessories.020000000008'),[{...cached,context:{deviceId:'other-child'}}]);
  const child = fork(join(__dirname,'../homebridge-ui/server.js'),[],{
    env:{...process.env,HOMEBRIDGE_STORAGE_PATH:root,HOMEBRIDGE_CONFIG_PATH:join(root,'config.json')},
    stdio:['ignore','ignore','ignore','ipc'],
  });
  t.after(() => child.kill());
  assert.equal((await once(child,'message'))[0].action,'ready');
  const response = once(child,'message');
  child.send({action:'request',path:'/device-identifiers',requestId:1,body:{path:'/unrelated'}});
  const [result] = await response;
  assert.equal(result.payload.success,true);
  const rows = result.payload.data;
  assert.deepEqual(rows,[
    ['','configured-only','','','',''],['Old cached','legacy','','','',''],
    ['Gateway','gateway','2001:db8::2','AA:BB:CC:DD:EE:FF','',''],
    ['Same',id,'','','2001:db8::2','AA:BB:CC:DD:EE:FF'],
    ['Same','direct','192.0.2.3','00:11:22:33:44:55','',''],
    ['Invalid','invalid','','','',''],
  ]);

  class Element {
    constructor() { this.children = []; }
    replaceChildren() { this.children = []; }
    append(child) { this.children.push(child); }
    addEventListener() {}
  }
  const elements = new Map();
  const get = id => { if (!elements.has(id)) elements.set(id,new Element()); return elements.get(id); };
  let form = false;
  const html = await fs.readFile(join(__dirname,'../homebridge-ui/public/index.html'),'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  await vm.runInNewContext(script,{
    navigator:{language:'en'},document:{createElement:() => new Element(),getElementById:get},
    homebridge:{showSchemaForm() { form = true; }, fixScrollHeight() {}, async request(route) {
      assert.equal(route,'/device-identifiers'); return rows;
    }},
  });
  assert.equal(form,true);
  assert.deepEqual(get('rows').children[3].children.map(cell => cell.textContent),
    ['Same',id,'Unavailable','Unavailable','2001:db8::2','AA:BB:CC:DD:EE:FF']);
});
