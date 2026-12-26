'use strict';
function openVehicleInfo(){
  if(typeof db==='undefined' || !db.session || !['admin','staff'].includes(db.session.role)){
    alert('ही सुविधा फक्त Admin आणि Staff साठी आहे.');return;
  }
  openModal('<h3>📄 गाडीचे Documents</h3><p class="muted">गाडीचा नोंदणी नंबर टाका. त्या नंबरशी जोडलेली कागदपत्रे दिसतील.</p><label>गाडी नंबर</label><input id="saviRcNumber" maxlength="15" placeholder="MH12AB1234" style="text-transform:uppercase"><button class="gold wide" id="saviRcSearch" onclick="searchSaviVehicleInfo()">Documents शोधा</button><p id="saviRcStatus" class="muted" aria-live="polite"></p><div id="saviRcResult"></div>');
}
function searchSaviVehicleInfo(){
  var input=document.getElementById('saviRcNumber'),status=document.getElementById('saviRcStatus'),result=document.getElementById('saviRcResult'),button=document.getElementById('saviRcSearch');
  if(!input||!status||!result||!button)return;
  var rc=(input.value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(!/^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{1,4}$/.test(rc)){status.textContent='योग्य वाहन क्रमांक टाका.';return;}
  var norm=function(value){return String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');};
  var docs=(db.vehicleDocuments||[]).filter(function(d){
    return norm(d.vehicleReg)===rc || (!d.vehicleReg && norm(d.subject)===rc) || (d.subject && norm(d.subject).includes(rc));
  });
  result.innerHTML='';
  if(!docs.length){status.textContent='या गाडी नंबरसाठी Documents उपलब्ध नाहीत.';return;}
  result.innerHTML='<div class="section">मिळालेले Documents · '+docs.length+'</div>'+docs.map(function(d){
    return '<div class="item"><b>'+esc(d.type||'Document')+'</b><div class="muted">गाडी नंबर: '+esc(d.vehicleReg||rc)+' · Expiry: '+esc(d.expiry||'माहिती नाही')+'</div><a class="contact-link" href="'+esc(d.url||'')+'" target="_blank" rel="noopener">Document उघडा</a></div>';
  }).join('');
  status.textContent='Documents मिळाले.';
}