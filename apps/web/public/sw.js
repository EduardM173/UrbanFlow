self.addEventListener('push',event=>{
  if(!event.data) return;
  const notice=event.data.json();
  event.waitUntil(self.registration.showNotification(notice.title,{
    body:notice.text,tag:notice.id,data:{path:'/avisos'},icon:'/urbanflow.svg',
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/avisos'));
});
