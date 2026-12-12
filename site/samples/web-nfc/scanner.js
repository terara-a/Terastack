// Lifecycle separated from DOM rendering to test permission/abort races without NFC hardware.
export function createScanner({Reader,onState=()=>{},onReading=()=>{},onError=()=>{}}) {
  let current=null;
  const cleanup=session=>{
    session.reader.removeEventListener('reading',session.read);
    session.reader.removeEventListener('readingerror',session.error);
  };
  return {
    async start() {
      if(current) return false;
      let session;
      try {
        const reader=new Reader(),controller=new AbortController();
        session={reader,controller};
        session.read=event=>{if(current===session) {try {onReading(event);}catch(error){onError(error);}}};
        session.error=()=>{if(current===session) onError({name:'ReadingError'});};
        current=session;
        reader.addEventListener('reading',session.read);
        reader.addEventListener('readingerror',session.error);
        onState('requesting');
        // Called directly in the button's user activation, before any await.
        await reader.scan({signal:controller.signal});
        if(current!==session) return false;
        onState('scanning');return true;
      } catch(error) {
        // An old permission request must never overwrite the state of a restarted scan.
        if(session && current!==session) return false;
        if(session) {current=null;cleanup(session);session.controller.abort();}
        onState('idle');onError(error);return false;
      }
    },
    stop() {
      if(!current) return;
      const session=current;current=null;cleanup(session);session.controller.abort();onState('idle');
    }
  };
}
