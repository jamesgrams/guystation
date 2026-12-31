var messages = [];
var fetchedMessages = false;
var id;

self.addEventListener('message', function(event){
    var data = JSON.parse(event.data);
    id = data.id;
} );

self.addEventListener('install', event => {
    console.log('Service Worker installing.');
    event.waitUntil(self.skipWaiting());
    setInterval( syncMessages, 5000 );
});
  
self.addEventListener('activate', event => {
    console.log('Service Worker activating.');
});

self.addEventListener('fetch', event => {
    // Forwarding a multipart game upload through fetch() hides native XHR upload progress.
    if( event.request.method !== 'GET' ) return;
    event.respondWith( fetch(event.request) );
});

/**
 * Display any new messages if needed.
 */
function syncMessages(){
    const latest = messages.length ? messages[messages.length - 1].id : 0;
    fetch( "//" + self.location.hostname + ":8080/message?omitSystems=true&latest=" + latest, {
        method: "get",
        credentials: "include"
    } )
    .then( function(response) {
            if( response.status != 200 ) return;
            response.json().then(
                function(response) {
                    if( Array.isArray(response.messages) && JSON.stringify(messages) != JSON.stringify(response.messages) ) {

                        clients.matchAll({
                            type: 'window',
                            includeUncontrolled: true
                        })
                        .then(function(windowClients) {
                     
                            var clientIsVisible = false;
                     
                            for (var i = 0; i < windowClients.length; i++) {
                                const windowClient = windowClients[i];
                     
                                if (windowClient.visibilityState==="visible") {
                                    clientIsVisible = true;
                                    break;
                                }
                            }

                            if( !clientIsVisible && fetchedMessages ) {
                                var maxId = messages.length ? messages[messages.length-1].id : -1;
                                
                                var newMessages = [];
                                // determine the new messages
                                for( var i=response.messages.length-1; i>=0; i-- ) {
                                    if( response.messages[i].id > maxId ) {
                                        newMessages.push( response.messages[i] );
                                    }
                                    else{
                                        break;
                                    }
                                }
                                newMessages = newMessages.filter( el => el.user.id != id );
                                for( var i=0; i<newMessages.length; i++ ) {
                                    const icon = newMessages[i].user.icon;
                                    const avatar = /^\/message-icon\/[a-f0-9]{40}$/.test(icon) ? icon :
                                        icon && /^[a-z-]+$/.test(icon) ? "/assets/animals/" + icon + ".svg" : "/assets/icons/android-icon-192x192.png";
                                    self.registration.showNotification( "GuyStation", {
                                        body: newMessages[i].user.name + ": " + (newMessages[i].content || newMessages[i].file.name),
                                        badge: "./icons/android-icon-96x96.png",
                                        icon: avatar
                                    } );
                                }
                            }
                            messages = response.messages;
                            fetchedMessages = true;
                        });
            
                    }
                    else {
                        fetchedMessages = true;
                    }
                }
            )

        }
    );
}
