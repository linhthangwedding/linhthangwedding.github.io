/**
 * Linh & Thang RSVP receiver, bound to the wedding Master Google Sheet.
 *
 * Public invitation links live INSIDE the existing Guest List tables:
 *   Bride-side pink table: Name B, RSVP F, count G, selected party H, Link I
 *   Other guest table:     Name L, RSVP R, count S, selected party T, Link U
 *   RSVP count and selected party are calculated from private registry H/I/Y.
 *   Runtime column lookup uses headers, not fixed Guest List positions.
 *
 * Slugs and links automatically recalculate in Google Sheets formulas.
 * PREP mode: only the newest guest link works; old test slugs are ignored.
 * LIVE mode: old and new slugs (created after launch) point to one guest ID.
 * At launch, run activateWeddingInvitations() once. No redeploy is needed.
 *
 * The hidden "RSVP Online" tab is only a private token/response registry.
 * Never publish the guest list or its long token values in the GitHub repo.
 * After editing this file in Apps Script, redeploy a NEW version.
 */
const REGISTRY_TAB = "RSVP Online";
const GUEST_TAB = "Guest List";
const WEDDING_EVENT = "Đám cưới";
const MASTER_SPREADSHEET_ID = "1WCea4Ju0-sWCj_ZSxH5n82MpcYN0cSGIA9s01gSGO2o";

// Explicitly open the wedding master sheet. A deployed Web App may have no
// active spreadsheet context, even when the script works from the editor.
function getWeddingBook_() {
  return SpreadsheetApp.openById(MASTER_SPREADSHEET_ID);
}

function cleanText_(value, max) {
  var s = String(value == null ? "" : value).trim().slice(0, max || 1000);
  return /^[=+@\-]/.test(s) ? "'" + s : s;
}
/**
 * The active mode lives in hidden RSVP Online V2; launch time in W2.
 * Current slug Q, last-seen snapshot U, alias history in RSVP Link History.
 */
/**
 * PREP: do not archive trial links; only sync the current slug snapshot.
 * LIVE: keep every former slug after the launch timestamp for the same ID.
 */
function getInvitationPhase_(book) {
  var registry = book.getSheetByName(REGISTRY_TAB);
  if (!registry) throw new Error("Missing RSVP Online");
  var state = registry.getRange(2,22,1,2).getValues()[0];
  var mode = String(state[0] || "").trim();
  var started = state[1];
  var ms = started instanceof Date && !isNaN(started.getTime()) ?
    started.getTime() : null;
  return {live:mode === "LIVE" && ms !== null, startedMs:ms};
}
function syncAliasSnapshots_(book) {
  var registry = book.getSheetByName(REGISTRY_TAB);
  var history = book.getSheetByName("RSVP Link History");
  if (!registry || !history) throw new Error("Missing invitation registry/history");
  var count = registry.getLastRow() - 1;
  if (count < 1) return;
  var phase = getInvitationPhase_(book);
  var rows = registry.getRange(2,1,count,21).getDisplayValues();
  var changed = false, changedItems = [], snapshots = [];
  rows.forEach(function(rec) {
    var id = String(rec[0] || "").trim();
    var current = String(rec[16] || "").trim();
    var previous = String(rec[20] || "").trim();
    if (current !== previous) {
      changed = true;
      if (phase.live && id && previous) changedItems.push([previous,id]);
    }
    snapshots.push([current]);
  });
  if (!changed) return;
  if (phase.live && changedItems.length) {
    var last = history.getLastRow();
    var known = last > 1 ? history.getRange(2,1,last-1,3).getValues() : [];
    var used = {};
    known.forEach(function(row) {
      var timestamp = row[2] instanceof Date ? row[2].getTime() : NaN;
      if (timestamp >= phase.startedMs)
        used[String(row[0]) + "\u0001" + String(row[1])] = true;
    });
    var additions = [], now = new Date();
    changedItems.forEach(function(pair) {
      var key = pair[0]+"\u0001"+pair[1];
      if (!used[key]) {
        additions.push([pair[0],pair[1],now,"Tự lưu sau khi phát thiệp"]);
        used[key] = true;
      }
    });
    if (additions.length) {
      var first = history.getLastRow()+1;
      var capacity = history.getMaxRows();
      if (first + additions.length - 1 > capacity)
        history.insertRowsAfter(capacity,first+additions.length-1-capacity);
      history.getRange(first,1,additions.length,4).setValues(additions);
    }
  }
  registry.getRange(2,21,count,1).setValues(snapshots);
  SpreadsheetApp.flush();
}
/**
 * Run this ONCE when the invitations are ready to send officially.
 * It takes a PREP baseline before recording the official launch time.
 * No redeploy is required at launch, only a single manual Run.
 */
function activateWeddingInvitations() {
  var lock=LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error("Cannot obtain sheet lock");
  try {
    var book=getWeddingBook_();
    var registry=book.getSheetByName(REGISTRY_TAB);
    var current=getInvitationPhase_(book);
    if (current.live) return "Đã bật LIVE trước đó, không thay đổi thời điểm phát thiệp.";
    registry.getRange(2,22).setValue("PREP");
    syncAliasSnapshots_(book);
    registry.getRange(2,23).setValue(new Date());
    registry.getRange(2,22).setValue("LIVE");
    SpreadsheetApp.flush();
    return "Đã bật LIVE: bắt đầu giữ link cũ kể từ bây giờ.";
  } finally {
    lock.releaseLock();
  }
}

function syncAliasesWithLock_(book) {
  var lock = LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try { syncAliasSnapshots_(book); }
  finally { lock.releaseLock(); }
}
/**
 * Bound-sheet name edits. Detect columns by "Tên khách mời" headers rather
 * than hard-coding B/J (the right-hand table may shift when columns are added).
 */
/**
 * Find the real table headings below any notes or title rows.
 * Both guest tables must be present before RSVP can write to a guest row.
 */
function readGuestHeader_(sheet) {
  var width=sheet.getLastColumn();
  var height=Math.min(50,sheet.getLastRow());
  if (!width || !height) throw new Error("Guest List is empty");
  var rows=sheet.getRange(1,1,height,width).getDisplayValues();
  for (var r=0;r<rows.length;r++) {
    var headers=rows[r].map(function(value){return String(value || "").trim();});
    var count=function(test){return headers.filter(test).length;};
    if (count(function(h){return h === "Tên khách mời" || h === "Name";}) >= 2 &&
        count(function(h){return h === "Link";}) >= 2 &&
        count(function(h){return h === "RSVP";}) >= 2 &&
        count(function(h){return h === "Event";}) >= 2)
      return {rowNumber:r+1,values:headers};
  }
  throw new Error("Guest List header row not found");
}

function onEdit(e) {
  if (!e || !e.range || e.range.getSheet().getName() !== GUEST_TAB) return;
  if (e.range.getLastRow() < 2) return;
  var sheet=e.range.getSheet();
  var header=readGuestHeader_(sheet);
  if (e.range.getLastRow() <= header.rowNumber) return;
  var headers=header.values;
  var first=e.range.getColumn(), last=e.range.getLastColumn();
  var editedNameColumn=false;
  for (var i=0;i<headers.length;i++) {
    if ((headers[i]==="Tên khách mời" || headers[i]==="Name") &&
        i+1>=first && i+1<=last) editedNameColumn=true;
  }
  if (!editedNameColumn) return;
  SpreadsheetApp.flush();
  var book=e.source || getWeddingBook_();
  invalidateGuestNameCacheForEdit_(book,e.range.getRow(),e.range.getLastRow());
  syncAliasesWithLock_(book);
}
/**
 * Resolve a CURRENT slug, a historic slug or a legacy random invitation ID.
 * Always return a STABLE registry record, never identify guests by their names.
 * Ambiguity across two invitations fails closed.
 */
/**
 * PREP: current slug only. Old pre-launch test URLs do not work.
 * LIVE: current slug + any previous slug archived after activation.
 * Always match against the same immutable invitation ID.
 */
function findInvite_(book, invite) {
  if (!/^[a-z0-9][a-z0-9-]{1,75}$/.test(invite)) return null;
  var registry = book.getSheetByName(REGISTRY_TAB);
  if (!registry) return null;
  var count = registry.getLastRow()-1;
  if (count < 1) return null;
  var phase=getInvitationPhase_(book);
  // PREP is read-only: search only the slug column, not every full record.
  // Detect collisions with findAll(); never match an ambiguous invitation.
  if (!phase.live) {
    var hits=registry.getRange(2,17,count,1)
      .createTextFinder(invite).matchEntireCell(true).findAll();
    if (hits.length !== 1) return null;
    var index=hits[0].getRow();
    var rec=registry.getRange(index,1,1,25).getDisplayValues()[0];
    if (!String(rec[0]||"").trim() ||
        String(rec[16]||"").trim() !== invite) return null;
    return {registry:registry,index:index,row:rec};
  }

  // LIVE still checks post-launch aliases against stable internal guest IDs.
  var rows=registry.getRange(2,1,count,25).getDisplayValues();
  var candidates={},byId={};
  rows.forEach(function(rec,i) {
    var id=String(rec[0]||"").trim();
    if (!id) return;
    byId[id]={registry:registry,index:i+2,row:rec};
    if (String(rec[16]||"").trim()===invite) candidates[id]=true;
  });
  if (phase.live) {
    var history=book.getSheetByName("RSVP Link History");
    if (!history) return null;
    var last=history.getLastRow();
    if (last>1) {
      var aliases=history.getRange(2,1,last-1,3).getValues();
      aliases.forEach(function(row) {
        var timestamp=row[2] instanceof Date ? row[2].getTime() : NaN;
        var id=String(row[1]||"").trim();
        if (timestamp>=phase.startedMs && String(row[0]||"").trim()===invite && byId[id])
          candidates[id]=true;
      });
    }
  }
  var ids=Object.keys(candidates);
  return ids.length===1?byId[ids[0]]:null;
}

/**
 * Short-lived, script-only cache for guest DISPLAY NAMES and source locations.
 * We never cache RSVP status, the official PREP/LIVE phase, or authorization.
 * findInvite_ still validates the CURRENT slug against the private registry
 * before this cache is consulted, preserving PREP and LIVE link rules.
 */
var GUEST_CACHE_SECONDS_ = 300;
function getCachedGuest_(record) {
  var id = String(record[0] || "").trim();
  if (!id) return null;
  try {
    var value = CacheService.getScriptCache().get("ltw:guest:v3:" + id);
    if (!value) return null;
    var data = JSON.parse(value);
    if (data && data.name &&
        data.side === String(record[14] || "").trim() &&
        data.sourceRow === String(record[15] || "").trim() &&
        data.slug === String(record[16] || "").trim()) {
      return {name:data.name, event:String(record[3] || "").trim()};
    }
  } catch (_) { /* Cache outages must never prevent an invitation lookup. */ }
  return null;
}
function cacheGuest_(record, guest) {
  var id = String(record[0] || "").trim();
  if (!id || !guest || !guest.name) return;
  try {
    CacheService.getScriptCache().put("ltw:guest:v3:" + id, JSON.stringify({
      name:guest.name,
      side:String(record[14] || "").trim(),
      sourceRow:String(record[15] || "").trim(),
      slug:String(record[16] || "").trim()
    }),GUEST_CACHE_SECONDS_);
  } catch (_) { /* Cache is optional: direct spreadsheet lookup remains valid. */ }
}
/**
 * Read one precise Guest List row from the stable registry source pointer,
 * rather than TextFinder-scanning all guest links on every first visit.
 * Column positions come from the actual header row below any notes or titles.
 * If the pointer is stale or columns differ, use strict legacy search.
 *
 * This is used ONLY by the read-only guest endpoint, never RSVP submission.
 * RSVP submissions continue to use locateGuest_ duplicate-link checks.
 */
function locateGuestForDisplay_(book, record) {
  var cached = getCachedGuest_(record);
  if (cached) return cached;

  var sheet = book.getSheetByName(GUEST_TAB);
  var sourceRow = Number(record[15]);
  var side = String(record[14] || "").trim();
  var slug = String(record[16] || "").trim();
  if (sheet && Number.isInteger(sourceRow) && sourceRow >= 2 &&
      sourceRow <= sheet.getLastRow() &&
      (side === "LEFT" || side === "RIGHT") &&
      /^[a-z0-9][a-z0-9-]{1,75}$/.test(slug)) {
    try {
      var header=readGuestHeader_(sheet);
      var schema={width:sheet.getLastColumn(),nameCols:[],linkCols:[]};
      header.values.forEach(function(h,i) {
        if (h === "Tên khách mời" || h === "Name") schema.nameCols.push(i);
        if (h === "Link") schema.linkCols.push(i);
      });
      var which=side === "LEFT" ? 0 : 1;
      if (schema.nameCols.length > which && schema.linkCols.length > which) {
        var nameCol=schema.nameCols[which], linkCol=schema.linkCols[which];
        if (linkCol > nameCol) {
          var row=sheet.getRange(sourceRow,nameCol+1,1,linkCol-nameCol+1)
            .getDisplayValues()[0];
          var name=String(row[0] || "").trim();
          var url=String(row[linkCol-nameCol] || "").trim();
          var foundSlug=url.match(
            /^https:\/\/linhthangwedding\.github\.io\/\?i=([a-z0-9-]{2,76})(?:&to=[^#\s]*)?$/
          );
          if (name && foundSlug && foundSlug[1] === slug) {
            var guest={name:name,event:String(record[3] || "").trim()};
            cacheGuest_(record,guest);
            return guest;
          }
        }
      }
    } catch (_) { /* Use strict lookup if row pointers cannot be read. */ }
  }
  var fallback=locateGuest_(book,record);
  if (fallback) cacheGuest_(record,fallback);
  return fallback;
}
// Manual name changes need to invalidate cached names, even if an edit
// changes only accents/punctuation and leaves the readable slug unchanged.
function invalidateGuestNameCacheForEdit_(book, firstRow, lastRow) {
  try {
    var registry=book.getSheetByName(REGISTRY_TAB);
    if (!registry || registry.getLastRow()<2) return;
    var pairs=registry.getRange(2,1,registry.getLastRow()-1,16)
      .getDisplayValues();
    var keys=[];
    pairs.forEach(function(row) {
      var index=Number(row[15]), id=String(row[0]||"").trim();
      if (id && index >= firstRow && index <= lastRow)
        keys.push("ltw:guest:v3:" + id);
    });
    if (keys.length) CacheService.getScriptCache().removeAll(keys);
    CacheService.getScriptCache().remove("ltw:columns:v3");
  } catch (_) { /* Correctness still gated by current registry slugs. */ }
}

/**
 * Find the current guest using the CURRENT Link slug, not its name or row number.
 * Formula changes propagate automatically when the guest name changes.
 */
function locateGuest_(book, record) {
  var sheet = book.getSheetByName(GUEST_TAB);
  if (!sheet || sheet.getLastRow() < 2) return null;
  var side = String(record[14] || "").trim();
  if (side !== "LEFT" && side !== "RIGHT") return null;
  // Determine columns by the real headers, not fixed positions. This also
  // supports changes to the table layout such as adding a column.
  var width = sheet.getLastColumn();
  var header = readGuestHeader_(sheet);
  var headers = header.values;
  var isGuestName = function(h){return h === "Tên khách mời" || h === "Name";};
  var getIndices = function(pred){
    var out=[]; for (var i=0;i<headers.length;i++) if(pred(headers[i])) out.push(i);
    return out;
  };
  var guestNames=getIndices(isGuestName);
  var links=getIndices(function(h){return h === "Link";});
  var responses=getIndices(function(h){return h === "RSVP";});
  var events=getIndices(function(h){return h === "Event";});
  var which = side === "LEFT" ? 0 : 1;
  if (guestNames.length < 2 || links.length < 2 || events.length < 2) return null;
  var nameCol=guestNames[which],linkCol=links[which],eventCol=events[which];
  var responseCol=-1;
  for (var j=0;j<responses.length;j++) {
    if (responses[j] > nameCol && responses[j] < linkCol) {responseCol=responses[j];break;}
  }
  if (responseCol < 0) return null;
  var slug=String(record[16] || "").trim();
  if (!/^[a-z0-9-]{2,76}$/.test(slug)) return null;
  // Use the exact current link in its ONE source column. The original
  // full-sheet scan read every cell even though only one guest was needed.
  // Current links may contain &to=<encoded display name> for instant paint.
  // It is only a display hint, NOT an invitation ID or RSVP authorization.
  // Keep matching legacy slug-only links and LIVE aliases by immutable ID.
  var expectedLink="https://linhthangwedding.github.io/?i="+slug;
  var firstGuestRow=header.rowNumber+1;
  if (sheet.getLastRow()<firstGuestRow) return null;
  var hits=sheet.getRange(firstGuestRow,linkCol+1,sheet.getLastRow()-header.rowNumber,1)
    .createTextFinder(expectedLink).matchCase(true).findAll();
  var match=null;
  for(var k=0;k<hits.length;k++){
    var rowNumber=hits[k].getRow();
    var row=sheet.getRange(rowNumber,1,1,width).getDisplayValues()[0];
    var link=String(row[linkCol]||"").trim();
    var parsed=link.match(/^https:\/\/linhthangwedding\.github\.io\/\?i=([a-z0-9-]{2,76})(?:&to=[^#&\s]*)?(?:&(?:vn|en)(?:=)?)?$/);
    if(!parsed || parsed[1] !== slug || !String(row[nameCol]||"").trim())
      continue;
    if(match) return null; // Never resolve a duplicated guest link.
    match={
      tab:sheet,rowNumber:rowNumber,name:String(row[nameCol]).trim(),
      event:String(row[eventCol]||"").trim(),responseCol:responseCol+1
    };
  }
  return match;
}
function canRsvp_(eventName) {
  // A blank Event cell in the wedding Guest List means not yet categorized,
  // but the guest is still in the Capella invitation list.
  // Both the Vinh engagement celebration and the HCM wedding can RSVP.
  return eventName === "" || eventName === WEDDING_EVENT ||
    eventName === "Dạm ngõ + Đám hỏi";
}
// Guests may submit or edit through February 10, 2027, 23:59:59 (Vietnam, UTC+7).
// The server is authoritative; the browser deadline is only for display.
var RSVP_DEADLINE_MS = Date.parse("2027-02-10T23:59:59.999+07:00");
function rsvpDeadlinePassed_() {
  return Date.now() > RSVP_DEADLINE_MS;
}
function normalizeRsvpVenue_(value) {
  var raw=String(value||"").split(",").map(function(item){return item.trim();});
  if (!raw.length || raw.some(function(item){return item!=="Vinh" && item!=="HCM";})) return "";
  return ["Vinh","HCM"].filter(function(venue){return raw.indexOf(venue)!==-1;}).join(", ");
}
function getRecordedReply_(record) {
  var answer = String(record[7] || "").trim();
  var answered = answer === "Có" || answer === "Không";
  return {
    responded:answered,
    attending:answer === "Có" ? "yes" : answer === "Không" ? "no" : null,
    partySize:answer === "Có" ? Number(record[8] || 0) : 0,
    venue:answer === "Có" ? normalizeRsvpVenue_(record[24]) : ""
  };
}
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
function js_(callback,obj) {
  return ContentService.createTextOutput(
    callback+"("+JSON.stringify(obj)+");"
  ).setMimeType(ContentService.MimeType.JAVASCRIPT);
}
/**
 * SAFE ONE-CLICK CHECK in the Apps Script editor.
 * Reads one CURRENT guest from the master spreadsheet; never sends RSVP,
 * changes the PREP/LIVE state, or writes guest data.
 * Select verifyWeddingBackend -> Run, and check the Execution log.
 */
function verifyWeddingBackend() {
  var book = getWeddingBook_();
  var registry = book.getSheetByName(REGISTRY_TAB);
  if (!registry) throw new Error("Missing RSVP Online registry");
  var slug = String(registry.getRange(2,17).getDisplayValue() || "").trim();
  if (!slug) throw new Error("Missing first guest slug in Q2");
  var found = findInvite_(book,slug);
  var guest = found && locateGuestForDisplay_(book,found.row);
  if (!guest) throw new Error("Guest not found. Check Guest List link and RSVP Online Q2.");
  var mode = getInvitationPhase_(book).live ? "LIVE" : "PREP";
  console.log("Wedding guest lookup OK | " + guest.name + " | Mode: " + mode);
  return "OK: " + guest.name + " (" + mode + ")";
}

function doGet(e) {
  var q=(e&&e.parameter)||{},callback=String(q.callback||"");
  if (!/^[A-Za-z_$][A-Za-z0-9_$]{0,80}$/.test(callback)) {
    return ContentService.createTextOutput("/* Invalid callback */")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  // Anonymous photo hearts never open the wedding spreadsheet or guest registry.
  if (q.action === "photo-hearts" || q.action === "photo-heart")
    return js_(callback,photoHearts_(q));
  if (q.action !== "guest" && q.action !== "status")
    return js_(callback,{saved:false,invalid:true});
  try {
    var book=getWeddingBook_();
    // PREP guest/status reads are read-only and do not acquire document locks.
    // LIVE preserves aliases for invitations already sent.
    if (getInvitationPhase_(book).live) syncAliasesWithLock_(book);
    var found=findInvite_(book,String(q.invite||"").trim());
    if (!found) return js_(callback,{valid:false,invalid:true});
    var reply=getRecordedReply_(found.row);
    // Receipt verification needs only the private registry row; avoid an
    // expensive second Guest List search on each confirmation poll.
    if (q.action === "status") {
      var receipt=String(q.receipt||"");
      return js_(callback,{
        saved:!!receipt && receipt===String(found.row[11]||"").trim(),
        responded:reply.responded,
        attending:reply.attending,
        partySize:reply.partySize,
        venue:reply.venue,
        venueSupported:true
      });
    }
    // Registry B is the live formula linked to Guest List's display name;
    // Q (validated above by findInvite_) is calculated from that same name.
    // Avoid a second Guest List read + link scan on every first-time visit.
    // RSVP writes still validate the source guest row independently.
    var displayName=String(found.row[1] || "").trim();
    var guestEvent=String(found.row[3] || "").trim();
    if (!displayName) return js_(callback,{valid:false,invalid:true});
    var canReply=canRsvp_(guestEvent) && !rsvpDeadlinePassed_();
    return js_(callback,{
      valid:true,
      name:displayName.slice(0,120),
      canRsvp:canReply && !reply.responded,
      // Edits are allowed for the same verified invitation until the deadline.
      canEdit:canReply,
      responded:reply.responded,
      attending:reply.attending,
      partySize:reply.partySize,
      venue:reply.venue,
      venueSupported:true,
      deadlinePassed:rsvpDeadlinePassed_()
    });
  } catch(err) {
    // Expose a non-sensitive error state rather than silently returning an
    // RSVP receipt-shaped response when a guest name lookup has failed.
    console.error("Wedding RSVP read error",err);
    return js_(callback,{valid:false,saved:false,error:"backend_unavailable"});
  }
}

/**
 * Shared, anonymous polaroid hearts. Only random browser identifiers are used;
 * no invitation codes, names, emails or guest records are stored or returned.
 * Cumulative per-browser totals make retries and out-of-order deliveries
 * idempotent. Script locks serialize simultaneous visitors safely.
 * PropertiesService and Utilities require no extra Google data permissions.
 */
var PHOTO_HEART_IDS_ = ["keukenhof","rotterdam","zaandam"];
var PHOTO_HEART_PREFIX_ = "ltw:photo-hearts:v1:";
function photoHeartClient_(client) {
  if (!/^[a-f0-9]{32}$/.test(client)) return "";
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,client)
    .map(function(b){return ("0"+((b+256)%256).toString(16)).slice(-2);})
    .join("").slice(0,24);
}
function photoHeartBucket_(value) {
  if (!value) return {};
  var data=JSON.parse(value);
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("Invalid photo-heart bucket");
  return data;
}
function photoHeartTotal_(value) {
  // Preserve every heart saved by the original one-heart-per-browser version.
  if(value===true) return 1;
  return typeof value==="number" && Number.isSafeInteger(value) && value>0 ? value : 0;
}
function photoHeartSnapshot_(all,client) {
  var counts={},liked={},mine={};
  PHOTO_HEART_IDS_.forEach(function(photo){
    var count=0;
    mine[photo]=0;
    for(var i=0;i<16;i++){
      var key=PHOTO_HEART_PREFIX_+photo+":"+i.toString(16);
      var bucket=photoHeartBucket_(all[key]);
      Object.keys(bucket).forEach(function(k){
        if(/^[a-f0-9]{23}$/.test(k)) count+=photoHeartTotal_(bucket[k]);
      });
      if(client && client.charAt(0)===i.toString(16))
        mine[photo]=photoHeartTotal_(bucket[client.slice(1)]);
    }
    counts[photo]=count;
    liked[photo]=mine[photo]>0;
  });
  return {ok:true,heartsSupported:true,heartsVersion:2,counts:counts,mine:mine,liked:liked};
}
function photoHearts_(q) {
  var writing=q.action==="photo-heart";
  var rawClient=String(q.client||"");
  var client=photoHeartClient_(rawClient);
  var photo=String(q.photo||"");
  var cumulative=q.taps!==undefined;
  var target=Number(q.taps);
  if((rawClient && !client) || (writing && (!client ||
      PHOTO_HEART_IDS_.indexOf(photo)<0 || (cumulative ?
        (!/^[1-9][0-9]{0,8}$/.test(String(q.taps)) || !Number.isSafeInteger(target)) :
        !/^[01]$/.test(String(q.liked))))))
    return {ok:false,error:"invalid_parameters"};
  var lock=LockService.getScriptLock();
  if(!lock.tryLock(10000)) return {ok:false,error:"busy"};
  try{
    var store=PropertiesService.getScriptProperties();
    var all=store.getProperties();
    if(writing){
      var key=PHOTO_HEART_PREFIX_+photo+":"+client.charAt(0);
      var bucket=photoHeartBucket_(all[key]);
      var member=client.slice(1),current=photoHeartTotal_(bucket[member]);
      // An older cached toggle page must not remove cumulative hearts.
      var want=cumulative ? Math.max(current,target) :
        (typeof bucket[member]==="number" ? current : (String(q.liked)==="1" ? 1 : 0));
      if(current!==want){
        if(want) bucket[member]=cumulative ? want : true;
        else delete bucket[member];
        var serialized=JSON.stringify(bucket);
        if(serialized.length>8000) return {ok:false,error:"capacity"};
        store.setProperty(key,serialized);
        all[key]=serialized;
      }
    }
    return photoHeartSnapshot_(all,client);
  }catch(err){
    console.error("Photo-heart request failed",err);
    return {ok:false,error:"hearts_unavailable"};
  }finally{
    lock.releaseLock();
  }
}
function doPost(e) {
  var p=(e&&e.parameter)||{};
  var invite=String(p.invite||"").trim();
  var attending=String(p.attending||"").trim();
  var venue=normalizeRsvpVenue_(p.venue);
  var receipt=String(p.receipt||"").trim();
  if (!/^[a-z0-9][a-z0-9-]{1,75}$/.test(invite) ||
      !/^(yes|no)$/.test(attending) ||
      (attending==="yes" && !venue) ||
      !/^[a-zA-Z0-9-]{8,100}$/.test(receipt))
    return json_({ok:false,error:"invalid_parameters"});

  var lock=LockService.getDocumentLock()||LockService.getScriptLock();
  if (!lock.tryLock(15000)) return json_({ok:false,error:"busy"});
  try {
    if (rsvpDeadlinePassed_())
      return json_({ok:false,error:"rsvp_deadline_passed"});
    var book=getWeddingBook_();
    // PREP does not need the costly full-registry alias synchronization.
    // LIVE still protects old slugs under this same submission lock.
    if (getInvitationPhase_(book).live) syncAliasSnapshots_(book);
    var found=findInvite_(book,invite);
    if (!found) return json_({ok:false,error:"unknown_invitation"});
    // Updating an existing reply is permitted through the same verified
    // personal invitation. Every update remains deadline- and event-gated.
    // Repeated delivery of an identical receipt is idempotent.
    if (receipt === String(found.row[11] || "").trim())
      return json_({ok:true,unchanged:true});
    var guest=locateGuest_(book,found.row);
    if (!guest) return json_({ok:false,error:"guest_link_not_found"});
    if (!canRsvp_(guest.event))
      return json_({ok:false,error:"event_not_confirmed"});

    var count=attending==="yes" ?
      Math.max(1,Math.min(10,parseInt(p.party_size,10)||1)) : 0;
    var answer=attending==="yes"?"Có":"Không";
    // An attendance-only amendment must not accidentally erase a previous
    // written wish. A newly provided nonempty wish replaces the old one.
    var submittedNote=cleanText_(p.wishes,1000);
    var note=submittedNote || String(found.row[9] || "");
    var time=new Date();

    // RSVP Online Y stores the selected celebration without changing H:L.
    // Set the venue before the receipt, so a confirmed receipt implies it is saved.
    found.registry.getRange(found.index,25).setValue(attending==="yes" ? venue : "");
    found.registry.getRange(found.index,8,1,5)
      .setValues([[answer,count,note,time,receipt]]);
    // Attendance count has its own column (G/R); RSVP F/Q is just Có/Không.
    guest.tab.getRange(guest.rowNumber,guest.responseCol).setValue(answer);
    SpreadsheetApp.flush();
    return json_({ok:true});
  }catch(err){
    return json_({ok:false,error:"server_error"});
  }finally{
    lock.releaseLock();
  }
}

