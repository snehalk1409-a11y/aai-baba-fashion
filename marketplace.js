/* Aai Baba Fashion: secure checkout requests, address book and account order history. */
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const account = window.abAccount;
  if (!account) return;
  const el = (tag, text, attrs = {}) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  };
  const button = (text, fn, attrs = {}) => {
    const b = el('button', text, {type:'button', ...attrs});
    b.onclick = fn;
    return b;
  };
  const money = paise => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(Number(paise)/100);
  const dialog = el('dialog', undefined, {id:'abMarketplaceDialog','aria-labelledby':'abMarketplaceTitle'});
  const heading = el('h2', '', {id:'abMarketplaceTitle'});
  const area = el('div'); const feedback = el('p','',{class:'abStatus',role:'status','aria-live':'polite'});
  dialog.append(el('div',undefined,{class:'abDialogHead'}),area,feedback);
  dialog.firstChild.append(heading,button('Close ×',()=>dialog.close(),{'aria-label':'Close dialog'}));
  document.body.append(dialog);
  let sequence = 0, orderSequence = 0, checkoutId = null, cartSignature = '', checkoutBusy = false;
  const addressColumns = 'id,full_name,mobile,street,city,state,pin_code';
  const addrFields = [
    ['full_name','Full name','text','name',100],['mobile','Mobile (10 digits)','tel','tel-national',10],
    ['street','Street address','text','street-address',300],['city','City','text','address-level2',100],
    ['state','State','text','address-level1',100],['pin_code','PIN code','text','postal-code',6]
  ];
  const labelAddress = a => [a.full_name,a.street,a.city,a.state,a.pin_code,a.mobile].filter(Boolean).join(', ');
  const request = (path,method='GET',body,prefer) => account.request(path,method,body,prefer);
  function begin(title) {
    const generation=++sequence;
    heading.textContent=title; area.replaceChildren(); feedback.textContent='';
    if (!dialog.open) dialog.showModal();
    return generation;
  }
  function still(generation) { return sequence===generation && dialog.open; }
  dialog.addEventListener('close',()=>{sequence++;area.replaceChildren();feedback.textContent=''});
  function requireLogin() {
    if (account.user()) return true;
    if (dialog.open) dialog.close();
    byId('profileDialog').hidden=true;byId('myProfileDrawer').hidden=true;
    account.login();return false;
  }
  function cartLines() {
    return data.filter(x=>x.live&&Number.isInteger(Number(cart[x.id]))&&Number(cart[x.id])>0)
      .map(x=>({product_id:x.id,quantity:Number(cart[x.id]),name:x.n,stock:x.stock,unit_price_paise:Math.round(x.p*100)}));
  }
  function cartBox() {
    const target=byId('abCartCheckout'); if(!target) return;
    target.hidden=mode!=='cart'; if(target.hidden) return;
    const items=cartLines(), sampleCount=data.filter(x=>!x.live).reduce((n,x)=>n+(Number(cart[x.id])||0),0);
    target.replaceChildren(el('h3','Order request'),el('p','Approved products subtotal: '+money(items.reduce((n,x)=>n+x.quantity*x.unit_price_paise,0))));
    if(sampleCount) target.append(el('p',sampleCount+' sample item(s) excluded from any real order.'));
    const invalid=items.some(x=>x.quantity>20||x.quantity>x.stock||x.unit_price_paise<=0);
    if(invalid) target.append(el('p','Adjust quantities. A maximum of 20 per product and current stock applies.'));
    const b=button('Continue to checkout',()=>openAddress('checkout')); b.disabled=!items.length||invalid||items.length>30;
    target.append(b,el('small','No online payment. Store confirmation and delivery terms are required.'));
    if(!items.length) target.append(el('small','Only approved, in-stock seller listings can be requested.'));
  }
  function buildAddressForm(current,onSaved) {
    const form=el('form');
    for(const [key,label,type,autocomplete,max] of addrFields) {
      const l=el('label',label), input=el('input',undefined,{name:key,type,autocomplete,maxlength:String(max),required:''});
      input.value=current?.[key]||'';
      if(key==='mobile') {input.pattern='[6-9][0-9]{9}';input.inputMode='numeric';input.title='Enter a 10-digit Indian mobile number starting with 6–9';}
      if(key==='pin_code') {input.pattern='[1-9][0-9]{5}';input.inputMode='numeric';}
      if(key==='street') input.minLength=5;
      l.append(input);form.append(l);
    }
    const submit=el('button',current?'Save changes':'Save address',{type:'submit'});
    form.append(submit,el('small','Saved securely to your account. Do not enter payment details.'));
    form.onsubmit=async e=>{
      e.preventDefault();const generation=sequence;const user=account.user();if(!user)return;
      const body=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,String(v).trim()]));
      for(const [key,label] of addrFields){
        if(!body[key] || (key==='street' && body[key].length<5)){
          feedback.textContent=key==='street'?'Enter at least 5 characters for the street address.':'Please enter '+label.toLowerCase()+'.';
          form.elements.namedItem(key).focus();return;
        }
      }
      submit.disabled=true; feedback.textContent='Saving address…';
      try {
        const rows=await request('customer_addresses'+(current?'?id=eq.'+encodeURIComponent(current.id):''),current?'PATCH':'POST',body,'return=representation');
        if(!Array.isArray(rows)||rows.length!==1) throw Error('Address save not confirmed.');
        if(still(generation)) onSaved(rows[0]);
      }catch(e){if(still(generation))feedback.textContent=e.message;}
      finally{submit.disabled=false;}
    };
    return form;
  }
  async function openAddress(purpose='address',selected=null) {
    if(!requireLogin())return;
    const owner=account.user().id;
    let reviewed;
    const gen=begin(purpose==='checkout'?'Checkout • Order request':'My saved addresses');
    feedback.textContent='Loading your addresses…';
    try {
      const rows=await request('customer_addresses?select='+addressColumns+'&order=created_at.desc');
      if(!still(gen))return;
      if(!Array.isArray(rows))throw Error('Invalid address response.');
      feedback.textContent='';
      if(purpose==='checkout'){
        const items=cartLines();
        if(!items.length||items.some(x=>x.quantity>x.stock||x.quantity>20||x.unit_price_paise<=0)||items.length>30) {
          area.append(el('p','No eligible items or invalid quantities in cart. Return to cart and adjust.')); return;
        }
        reviewed=JSON.stringify(items);
        area.append(el('p','Merchandise subtotal: '+money(items.reduce((n,x)=>n+x.quantity*x.unit_price_paise,0))));
        for(const item of items) area.append(el('p',item.name+' × '+item.quantity));
        area.append(el('p','Submit an order request. Stock will be reserved; payment and delivery charges are not collected online. Store support will confirm fulfilment.'));
      }
      if(!rows.length)area.append(el('p','No addresses saved yet.'));
      const radioGroup=el('div');
      for(const a of rows) {
        const card=el('div',undefined,{class:'abSaved'});
        if(purpose==='checkout'){
          const input=el('input',undefined,{type:'radio',name:'abCheckoutAddress',value:a.id});
          input.checked=selected?selected===a.id:rows[0].id===a.id;
          const label=el('label');label.append(input,el('span',labelAddress(a)));card.append(label);
        }else{
          card.append(el('p',labelAddress(a)));
          card.append(button('Edit',()=>{const generation=begin('Edit address');area.append(buildAddressForm(a,()=>openAddress()));}));
          const del=button('Delete',async()=>{
            if(!confirm('Delete this saved address? Existing order records remain unchanged.'))return;
            del.disabled=true;
            try{const out=await request('customer_addresses?id=eq.'+encodeURIComponent(a.id),'DELETE',undefined,'return=representation');if(!Array.isArray(out)||out.length!==1)throw Error('Deletion not confirmed.');await openAddress();}
            catch(e){feedback.textContent=e.message;del.disabled=false;}
          });card.append(del);
        }
        radioGroup.append(card);
      }
      area.append(radioGroup);
      area.append(button('+ Add address',()=>{begin('Add delivery address');area.append(buildAddressForm(null,a=>openAddress(purpose,a.id)));}));
      if(purpose==='checkout'&&rows.length){
        const label=el('label'), accept=el('input',undefined,{type:'checkbox',id:'abRequestAccept'});label.append(accept,el('span','I understand that this is a pending order request, not a paid or confirmed purchase.'));accept.style.cssText='width:22px;height:22px;flex:0 0 22px;cursor:pointer';label.style.display='flex';label.style.alignItems='center';area.append(label);
        const submit=button('Submit order request',async()=>{
          if(checkoutBusy)return;
          const addr=radioGroup.querySelector('input:checked')?.value;
          if(!addr||!accept.checked){feedback.textContent='Select an address and acknowledge the order request terms.';return;}
          const lines=cartLines();
          if(!still(gen)||account.user()?.id!==owner)return;
          if(JSON.stringify(lines)!==reviewed){
            feedback.textContent='Your cart changed. Close checkout and review your cart before requesting the order.';
            submit.disabled=true;return;
          }
          const items=lines.map(({product_id,quantity})=>({product_id,quantity}));
          const current=account.user();if(!current||!items.length)return;
          const signature=JSON.stringify([current.id,addr,items]);if(signature!==cartSignature){checkoutId=crypto.randomUUID();cartSignature=signature;}
          checkoutBusy=true;submit.disabled=true;feedback.textContent='Submitting securely…';
          try {
            const id=await request('rpc/request_order','POST',{p_request:checkoutId,p_address:addr,p_items:items});
            if(typeof id!=='string'||!id)throw Error('Order confirmation incomplete. Retry with the same cart to recover the request.');
            if(account.user()?.id!==owner)return;
            for(const x of items){const p=data.find(d=>d.id===x.product_id);if(p){p.stock=Math.max(0,p.stock-x.quantity);p.pending=p.stock<=0;}if(cart[x.product_id]>x.quantity)cart[x.product_id]-=x.quantity;else delete cart[x.product_id];}
            render();cartSignature='';checkoutId=null;
            if(still(gen)){dialog.close(); await showOrders();}
          }catch(e){if(still(gen))feedback.textContent=e.message;submit.disabled=false;}
          finally{checkoutBusy=false;}
        });area.append(submit);
      }
    }catch(e){if(still(gen))feedback.textContent=e.message;}
  }
  byId('profileAddress').onclick=()=>openAddress();
  const orderSection=byId('myOrders');
  const liveOrders=el('div',undefined,{id:'abLiveOrders','aria-live':'polite'});orderSection.append(liveOrders);
  [...orderSection.querySelectorAll('article')].filter(x=>!liveOrders.contains(x)).forEach(x=>x.hidden=true);
  function orderCard(x,withActions=true){
    const card=el('article');
    card.append(el('h3','Order '+x.id),el('p','Status: '+x.status.replace(/^./,c=>c.toUpperCase())),el('p','Merchandise total: '+money(x.total_paise)),el('small','Requested '+new Date(x.created_at).toLocaleString('en-IN')));
    if(x.order_items?.length){
      const ul=el('ul');
      for(const item of x.order_items){ul.append(el('li',(item.products?.name||'Product')+' × '+item.quantity+' — '+money(item.unit_price_paise*item.quantity)));}
      card.append(ul);
    }
    if(withActions&&x.status==='pending'){
      const b=button('Cancel request',async()=>{if(!confirm('Cancel this pending order request?'))return;b.disabled=true;try{const r=await request('rpc/change_order_status','POST',{p_order:x.id,p_status:'cancelled'});if(r!=='cancelled')throw Error('Cancellation not confirmed');await showOrders();}catch(e){card.append(el('p',e.message,{role:'alert'}));b.disabled=false;}});
      card.append(b);
    }
    if(withActions)card.append(button('Track status',()=>{byId('headerTrack').click();byId('trackingId').value=x.id;trackOrder();}));
    return card;
  }
  async function showOrders(){
    const gen=++orderSequence;orderSection.hidden=false;byId('trackOrder').hidden=true;liveOrders.replaceChildren();
    if(!account.user()){liveOrders.append(el('p','Sign in to view your orders.'),button('Sign in',()=>requireLogin()));return;}
    liveOrders.append(el('p','Loading orders…'));
    try{
      const rows=await request('orders?select=id,total_paise,status,created_at,order_items(quantity,unit_price_paise,products(name))&customer_id=eq.'+encodeURIComponent(account.user().id)+'&order=created_at.desc');
      if(gen!==orderSequence)return;
      liveOrders.replaceChildren();
      if(!rows?.length)liveOrders.append(el('p','You have no order requests yet.'));
      else for(const row of rows)liveOrders.append(orderCard(row));
    }catch(e){if(gen===orderSequence)liveOrders.replaceChildren(el('p',e.message,{role:'alert'}));}
  }
  for(const id of ['headerOrders','profileOrders']) byId(id).addEventListener('click',showOrders);
  const track=byId('trackingResult');
  let trackSeq=0;
  async function trackOrder(){
    const gen=++trackSeq;const id=byId('trackingId').value.trim();
    track.replaceChildren();
    if(!account.user()){track.append(el('p','Sign in to track your order.'),button('Sign in',()=>requireLogin()));return;}
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)){track.textContent='Enter a valid order ID from My Orders.';return;}
    try{
      const rows=await request('orders?select=id,status,total_paise,created_at&customer_id=eq.'+encodeURIComponent(account.user().id)+'&id=eq.'+encodeURIComponent(id));
      if(gen!==trackSeq)return;
      if(!rows?.length){track.textContent='Order not found in your account.';return;}
      track.replaceChildren(orderCard(rows[0],false),el('small','Status is updated by Aai Baba Fashion; courier GPS tracking is not connected.'));
    }catch(e){if(gen===trackSeq)track.textContent=e.message;}
  }
  byId('trackNow').onclick=trackOrder;
  byId('trackingId').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.stopImmediatePropagation();trackOrder();}},true);
  byId('sampleTrack').hidden=true;
  window.addEventListener('ab-auth-change',()=>{sequence++;orderSequence++;trackSeq++;if(dialog.open)dialog.close();liveOrders.replaceChildren();track.replaceChildren();if(!orderSection.hidden)showOrders();});
  new MutationObserver(cartBox).observe(byId('products'),{childList:true});cartBox();
  // Existing remote assistant remains available for general styling questions. Catalogue
  // suggestions are free, local, deterministic and never label samples as purchasable.
  const oldGuide=window.abShoppingGuide;
  window.abShoppingGuide=(message,fallback=false)=>{
    const answer=oldGuide?.(message,fallback); if(answer)return answer;
    const query=message.toLowerCase().replace(/[०-९]/g,x=>String('०१२३४५६७८९'.indexOf(x)));
    if(!/recommend|suggest|under|below|budget|show|find|साडी|साड़ी|ज्वेलरी|सुझाव|शिफारस/.test(query))return fallback?'Ask about sarees, jewellery, budgets, styling, seller registration or order steps.':null;
    const max=query.match(/(?:under|below|budget|₹|च्या आत|पर्यंत)\s*(\d+[\d,]*)|([\d,]+)\s*(?:रुपये|पर्यंत|के अंदर)/);
    const cap=max?Number((max[1]||max[2]).replace(/,/g,'')):Infinity;
    const cat=/saree|साडी|साड़ी/.test(query)?'Sarees':/jewel|necklace|jhumka|ज्वेलरी|दागिने/.test(query)?'Jewellery':null;
    let candidates=data.filter(x=>x.live&&x.stock>0&&x.p>0&&x.p<=cap&&(!cat||x.c===cat));
    const words=query.split(/\s+/).filter(x=>x.length>3);
    candidates.sort((a,b)=>words.filter(x=>b.n.toLowerCase().includes(x)).length-words.filter(x=>a.n.toLowerCase().includes(x)).length||a.p-b.p);
    return candidates.length?'In-stock catalogue recommendations (not generative AI):\n'+candidates.slice(0,5).map(x=>x.n+' — '+money(x.p*100)).join('\n'):'No matching approved in-stock listings yet. Explore the sample collections for inspiration; samples are not for sale.';
  };
  // Install only where the browser supports it; explain manual fallback.
  const install=button('Install app',()=>{installHint.textContent='In your browser menu, select Install app or Add to Home Screen if available.';});
  const installHint=el('small','',{role:'status'});byId('contact').append(install,installHint);
  let installEvent=null;
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;});
  install.onclick=async()=>{if(installEvent){await installEvent.prompt();installEvent=null;}else installHint.textContent='Use your browser menu → Install app / Add to Home Screen if supported.';};
})();
