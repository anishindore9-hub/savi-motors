'use strict';
function openVehicleInfo(){
  if(typeof db==='undefined' || !db.session || !['admin','staff'].includes(db.session.role)){alert('ही सुविधा फक्त Admin आणि Staff साठी आहे.');return;}
  openModal('<h3>🚘 Vehicle Information</h3><p class="muted">वाहन नोंदणी क्रमांक टाका.</p><label>वाहन क्रमांक</label><input id="saviRcNumber" maxlength="15" placeholder="MH14AB1234" style="text-transform:uppercase"><button class="gold wide" id="saviRcSearch" onclick="searchSaviVehicleInfo()">माहिती शोधा</button><p id="saviRcStatus" class="muted" aria-live="polite"></p><div id="saviRcResult"></div>');
}
function searchSaviVehicleInfo(){
  var input=document.getElementById('saviRcNumber'),status=document.getElementById('saviRcStatus'),result=document.getElementById('saviRcResult'),button=document.getElementById('saviRcSearch');
  if(!input||!status||!result||!button)return;
  var rc=(input.value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(!/^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{1,4}$/.test(rc)){status.textContent='योग्य वाहन क्रमांक टाका.';return;}
  if(!firebase.functions){status.textContent='Firebase Functions SDK उपलब्ध नाही.';return;}
  button.disabled=true;status.textContent='वाहन माहिती शोधत आहे…';result.innerHTML='';
  firebase.app().functions('asia-south1').httpsCallable('vehicleQuickSearch')({rcNumber:rc}).then(function(response){
    var data=response&&response.data&&response.data.data;if(!data)throw new Error('वाहनाची माहिती उपलब्ध नाही.');
    var labels={registrationNumber:'नोंदणी क्रमांक',vehicleMaker:'कंपनी',vehicleModel:'मॉडेल',registrationDate:'नोंदणी तारीख',fuelType:'इंधन',vehicleClass:'वाहन वर्ग',rto:'RTO',insurance:'विमा',fitness:'Fitness',puc:'PUC',ownerCount:'मालकांची संख्या',ownerNumber:'मालक क्रमांक'};
    var html='<div class="section">मिळालेली वाहन माहिती</div>';
    Object.keys(data).forEach(function(key){var value=data[key];if(value===null||value===undefined||value==='')return;var display='';if(typeof value==='object'){display=Object.keys(value).map(function(sub){return (labels[sub]||sub)+': '+String(value[sub]===null?'':value[sub]);}).join(' · ');}else display=String(value);
      html+='<div class="item"><b>'+esc(labels[key]||key)+'</b><div class="muted" style="margin-top:5px">'+esc(display)+'</div></div>';
    });
    result.innerHTML=html;status.textContent='माहिती यशस्वीरीत्या मिळाली.';
  }).catch(function(error){console.error('Vehicle lookup failed:',error);var code=error&&error.code||'';status.textContent=code.indexOf('permission-denied')>=0?'फक्त Admin आणि सक्रिय Staff ला परवानगी आहे.':code.indexOf('failed-precondition')>=0?'API Token किंवा अधिकृतता तपासणे आवश्यक आहे.':(error.message||'माहिती मिळाली नाही. Backend Deploy तपासा.');
  }).finally(function(){button.disabled=false;});
}