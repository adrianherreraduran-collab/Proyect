// FVM_PERSISTENCE_V17
const fs=require('fs');
let Pool=null;try{({Pool}=require('pg'))}catch{}
let pool=null,dataFile='',enabled=false,lastError='',timer=null,pending=null,writeQueue=Promise.resolve();

function dbUrl(){return String(process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.RENDER_POSTGRES_URL||'').trim()}
function config(file){dataFile=file}
async function init(){
  const url=dbUrl();
  if(!url||!Pool){
    enabled=false;lastError=url?'Módulo pg no disponible':'DATABASE_URL no configurada';
    console.log('FVMarket persistence: file fallback · '+lastError);
    return {enabled:false,mode:'file',reason:lastError};
  }
  try{
    pool=new Pool({connectionString:url,ssl:{rejectUnauthorized:false},max:3,idleTimeoutMillis:15000,connectionTimeoutMillis:12000});
    await pool.query(`CREATE TABLE IF NOT EXISTS fvmarket_state (state_key TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    const q=await pool.query(`SELECT payload FROM fvmarket_state WHERE state_key='main' LIMIT 1`);
    if(q.rows.length){
      const raw=String(q.rows[0].payload||'');JSON.parse(raw);fs.writeFileSync(dataFile,raw);console.log('FVMarket persistence: restored state from Postgres');
    }else if(fs.existsSync(dataFile)){
      const raw=fs.readFileSync(dataFile,'utf8');JSON.parse(raw);await pool.query(`INSERT INTO fvmarket_state(state_key,payload,updated_at) VALUES('main',$1,NOW()) ON CONFLICT(state_key) DO UPDATE SET payload=EXCLUDED.payload,updated_at=NOW()`,[raw]);console.log('FVMarket persistence: initial state copied to Postgres');
    }
    enabled=true;lastError='';console.log('FVMarket persistence: Postgres enabled');return {enabled:true,mode:'postgres'};
  }catch(e){enabled=false;lastError=String(e.message||e);console.error('FVMarket persistence: Postgres unavailable · '+lastError);try{await pool?.end()}catch{}pool=null;return {enabled:false,mode:'file',reason:lastError}}
}
function writeRaw(raw){const job=writeQueue.then(()=>pool.query(`INSERT INTO fvmarket_state(state_key,payload,updated_at) VALUES('main',$1,NOW()) ON CONFLICT(state_key) DO UPDATE SET payload=EXCLUDED.payload,updated_at=NOW()`,[raw]));writeQueue=job.catch(()=>{});return job}
async function flush(){
  if(timer){clearTimeout(timer);timer=null}if(!enabled||!pool)return;if(pending==null){await writeQueue;return}const raw=pending;pending=null;
  try{await writeRaw(raw);lastError=''}catch(e){lastError=String(e.message||e);console.error('FVMarket persistence write failed:',lastError);if(pending==null)pending=raw}
  if(pending!=null){if(lastError){timer=setTimeout(flush,5000)}else scheduleRaw(pending);}
}
function scheduleRaw(raw){pending=raw;if(timer)clearTimeout(timer);timer=setTimeout(flush,180)}
function persist(data){if(!enabled)return;try{scheduleRaw(JSON.stringify(data,null,2))}catch(e){lastError=String(e.message||e)}}
async function replace(raw){
  const payload=typeof raw==='string'?raw:JSON.stringify(raw,null,2);
  if(timer){clearTimeout(timer);timer=null}pending=null;
  if(!enabled||!pool)return {enabled:false,mode:'file'};
  try{await writeRaw(payload);lastError='';return {enabled:true,mode:'postgres'}}
  catch(e){lastError=String(e.message||e);console.error('FVMarket persistence replacement failed:',lastError);throw new Error('No se pudo guardar el cambio completo en Postgres.');}
}
const { visitRange, summarizeVisits, dayFormat } = require('./website_visit_stats');
let visitsReady;
async function websiteVisits(increment = false, options = {}) {
  const day = options.day || dayFormat.format(new Date());
  const range = increment ? null : visitRange(options, day);
  const location = options.location || {};
  const region = String(location.region || '').slice(0, 120);
  const city = String(location.city || '').slice(0, 120);
  const country = /^[A-Z]{2}$/.test(location.country || '') ? location.country : '';
  let days, locations;
  if (enabled && pool) {
    visitsReady ??= (async () => {
      await pool.query('CREATE TABLE IF NOT EXISTS fvmarket_website_visits (day TEXT PRIMARY KEY, visits BIGINT NOT NULL)');
      await pool.query('CREATE TABLE IF NOT EXISTS fvmarket_visit_locations (day TEXT NOT NULL, country TEXT NOT NULL, region TEXT NOT NULL, city TEXT NOT NULL, visits BIGINT NOT NULL, PRIMARY KEY(day, country, region, city))');
    })().catch(error => { visitsReady = undefined; throw error; });
    await visitsReady;
    if (increment) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('INSERT INTO fvmarket_website_visits VALUES ($1, 1) ON CONFLICT (day) DO UPDATE SET visits = fvmarket_website_visits.visits + 1', [day]);
        await client.query('INSERT INTO fvmarket_visit_locations VALUES ($1, $2, $3, $4, 1) ON CONFLICT (day, country, region, city) DO UPDATE SET visits = fvmarket_visit_locations.visits + 1', [day, country, region, city]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
      return;
    }
    const result = await pool.query(
      "SELECT day, visits, '' AS country, '' AS region, '' AS city, 'day' AS kind FROM fvmarket_website_visits UNION ALL SELECT day, visits, country, region, city, 'location' AS kind FROM fvmarket_visit_locations WHERE day >= $1 AND day <= $2",
      [range.from, range.to]
    );
    days = Object.fromEntries(result.rows.filter(row => row.kind === 'day').map(row => [row.day, Number(row.visits)]));
    locations = result.rows.filter(row => row.kind === 'location');
  } else {
    if (dbUrl()) throw new Error('Postgres no disponible para el contador de visitas');
    const file = dataFile + '.visits.json';
    const stored = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    days = stored.days || stored;
    locations = stored.days ? stored.locations || [] : [];
    if (increment) {
      days[day] = (days[day] || 0) + 1;
      const row = locations.find(row => row.day === day && row.country === country && row.region === region && row.city === city);
      if (row) row.visits += 1;
      else locations.push({ day, country, region, city, visits: 1 });
      fs.writeFileSync(file + '.tmp', JSON.stringify({ days, locations }));
      fs.renameSync(file + '.tmp', file);
      return;
    }
  }
  return summarizeVisits(days, locations, range, day);
}
function status(){return {enabled,mode:enabled?'postgres':'file',dataFile,lastError}}
module.exports={config,init,persist,replace,status,flush,websiteVisits};
