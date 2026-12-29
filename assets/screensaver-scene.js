// The slow layers are painted just once per size. Only the visible train
// windows keep decoded artwork, even on stations with thousands of screenshots.
function drawScreensaver(canvas) {
    "use strict";
    const ctx = canvas.getContext("2d", {alpha: false});
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Reuse the measured menu speed. Chromium on the Pi can report an x86
    // desktop platform and leave deviceMemory unavailable over HTTP.
    const lightweight = document.querySelector("#systems.bookshelf-light") ||
        navigator.deviceMemory <= 2 || navigator.hardwareConcurrency <= 4;
    const tau = Math.PI * 2, random = Math.random;
    const start = performance.now();
    let width, height, scale, rail, sky, peaks, shore, bridge, stars, moonX, moonY, moon, wheelImage, smoke;
    let nextFrame, previous = -Infinity, closed = false;
    const engine = new Image(), cocoa = new Image();
    engine.src = "/assets/screensaver-engine.svg";
    // Reuse the menu's drawing, facing forward, with a conductor's cap.
    const dog = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    dog.setAttribute("xmlns", dog.namespaceURI);
    dog.setAttribute("viewBox", "0 0 120 96");
    dog.setAttribute("width", 360);
    dog.setAttribute("height", 288);
    dog.innerHTML = '<style>.dog{fill:#b96136;stroke:#251d29;stroke-width:1.65}.dog-cover{stroke:#b96136}</style>';
    drawDogBody(dog).setAttribute("transform", "translate(110 43) scale(-2.6 2.6)");
    dog.insertAdjacentHTML("beforeend", '<g stroke="#291f2b" stroke-width="3" stroke-linejoin="round">' +
        '<path fill="#d84b3e" d="M23 56Q31 72 56 77L55 89 24 73 6 79 14 65 0 56Z"/>' +
        '<path fill="#21405a" d="M26 28L17 15Q34 -2 63 5L77 11 67 21Z"/>' +
        '<path fill="#1a2d42" d="M27 25Q63 12 84 19L71 25 31 33Z"/>' +
        '<circle cx="52" cy="14" r="5" fill="#ffd089" stroke-width="2"/></g>');
    cocoa.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(dog.outerHTML);

    function circle(c, x, y, r, color) {
        c.fillStyle = color;
        c.beginPath();
        c.arc(x, y, r, 0, tau);
        c.fill();
    }
    function shape(c, color, ...points) {
        c.fillStyle = color;
        c.beginPath();
        for( let i = 0; i < points.length; i += 2 ) c.lineTo(points[i], points[i+1]);
        c.closePath();
        c.fill();
    }
    function gradient(c, y, bottom, ...colors) {
        const fill = c.createLinearGradient(0, y, 0, bottom);
        colors.forEach((color, i) => fill.addColorStop(i / (colors.length - 1), color));
        return fill;
    }
    function halo(c, x, y, radius, color) {
        const light = c.createRadialGradient(x, y, 0, x, y, radius);
        light.addColorStop(0, color);
        light.addColorStop(1, "rgba(255,201,121,0)");
        circle(c, x, y, radius, light);
    }
    function layer(w, h, paint) {
        const image = document.createElement("canvas");
        image.width = Math.ceil(w * scale);
        image.height = Math.ceil(h * scale);
        const c = image.getContext("2d");
        c.scale(image.width / w, image.height / h);
        paint(c);
        return {image, w, h};
    }
    function scroll(tile, y, offset) {
        for( let x = -(offset % tile.w); x < width; x += tile.w ) {
            ctx.drawImage(tile.image, x, y, tile.w + 0.6, tile.h);
        }
    }

    function night(c) {
        const horizon = height * .58;
        c.fillStyle = gradient(c, 0, horizon, "#090e29", "#1a2856", "#55508b", "#bd7694", "#ffc383");
        c.fillRect(0, 0, width, horizon + 1);
        c.fillStyle = gradient(c, horizon, height, "#7c6991", "#333d72", "#131e42", "#0a1026");
        c.fillRect(0, horizon, width, height - horizon);
        stars = [];
        const r = Math.min(width * .073, height * .068);
        moonX = width * (.19 + random() * .19);
        moonY = height * (.155 + random() * .065);
        for( let i = 0; i < width * height / 3300; i++ ) {
            const x = random() * width, y = random() * horizon * .72;
            if( Math.hypot(x - moonX, y - moonY) < r * 1.12 ) continue;
            if( i % 17 === 0 ) stars.push({x, y});
            c.globalAlpha = .18 + random() * .65;
            circle(c, x, y, .45 + random() * 1.1, "#fff2df");
        }
        c.globalAlpha = 1;
        moon = layer(r*6, r*6, m => {
            m.translate(3*r, 3*r);
            halo(m, 0, 0, r*3, "#ffd09158");
            halo(m, 0, 0, r*1.7, "#ffde9e77");
            circle(m, 0, 0, r, gradient(m, -r, r, "#fff7d9", "#ffd49a"));
            for( const [x,y,size] of [[-.52,-.23,.19],[-.3,-.41,.09],[.42,.45,.24],[.18,.2,.08],[.35,-.54,.1]] ) {
                circle(m, x*r, y*r, size*r, "#e8a25930");
            }
        });
        // Long, softly lit wisps near the horizon.
        for( let i = 0; i < 25; i++ ) {
            const x = random() * (width+320) - 250, y = horizon * (.45 + random() * .5);
            const w = 60 + random() * 320;
            c.fillStyle = "#ffb39725";
            c.beginPath();
            c.moveTo(x, y);
            c.quadraticCurveTo(x+w*.5, y-4, x+w*.66, y-7);
            c.quadraticCurveTo(x+w*.8, y-5, x+w, y);
            c.quadraticCurveTo(x+w*.6, y+4, x, y);
            c.fill();
        }
        // Broken reflections in the lake, seen between the arches.
        for( let i = 0; i < 540; i++ ) {
            const y = horizon + random() * (height - horizon);
            const reflection = i % 3 === 0;
            const x = reflection ? moonX + (random()-.5)*(y-horizon)*.72 : random() * width;
            c.fillStyle = reflection ? "#ffcf9a44" : "#9a99cf33";
            c.fillRect(x, y, 5 + random()*55, 1 + random()*2);
        }
    }

    function mountains(c) {
        for( let i = 0; i < 2; i++ ) {
            const base = i ? "#474778" : "#726197";
            for( let n = 0; n < 6; n++ ) {
                const x = n*300 + (i ? 190 : 65);
                const y = (i ? 65 : 10) + random()*110;
                for( const p of [x-1800, x, x+1800] ) {
                    // The same peak wraps at the ends of the panorama.
                    c.save();
                    c.translate(p, y);
                    shape(c, base, -410,320,-155,121,-128,113,-67,52,-48,50,0,0,73,61,90,62,160,134,390,320);
                    shape(c, i ? "#303964" : "#574f85", 0,0,73,61,90,62,160,134,390,320,35,320,-21,177,14,121,-8,94,15,56);
                    shape(c, i ? "#b18da6" : "#efb4b0", -103,88,-67,52,-48,50,0,0,73,61,90,62,128,102,
                        60,76,39,51,46,71,8,36,-24,72,-30,59,-50,78,-54,67);
                    shape(c, i ? "#71688d" : "#ae85a4", 0,0,73,61,90,62,128,102,60,76,39,51,46,71,8,36,-14,61);
                    c.restore();
                }
            }
        }
        c.fillStyle = gradient(c, 192, 320, "#393a6b00", "#2f3962");
        c.fillRect(0, 192, 1800, 128);
    }

    function forest(c) {
        for( let row = 0; row < 3; row++ ) {
            const color = ["#24355a", "#192948", "#111d38"][row];
            const slope = x => 79+row*31 + Math.sin(x*tau/1600+row)*20 + Math.cos(x*tau/400+row)*9;
            for( let x = 0; x < 1600; x += 5 ) {
                const y = slope(x);
                c.fillStyle = color;
                c.fillRect(x, y, 6, 190-y);
                const h = 12 + random() * (row === 2 ? 74 : 40);
                for( let j = 0; j < 3; j++ ) {
                    const span = h*(.10+j*.047), top = y-h+h*.24*j;
                    shape(c, color, x-span,top+h*.56,x,top,x+span,top+h*.56);
                }
            }
            if( row === 2 ) continue;
            for( let k = 0; k < 27; k++ ) {
                const x = 130+(k%9)*35+Math.floor(k/9)*515, y = slope(x);
                const w = 10+random()*24;
                c.fillStyle = "#18233e";
                c.fillRect(x, y-18, w, 23);
                shape(c, "#111d37", x-4,y-17,x+w/2,y-29,x+w+4,y-17);
                for( let j = 3; j < w-3; j += 7 ) {
                    c.fillStyle = random() > .3 ? "#ffca78" : "#a3594d";
                    c.fillRect(x+j, y-13, 3, 5);
                    halo(c, x+j, y-11, 10, "#ffab5166");
                }
            }
        }
    }

    function viaduct(c) {
        c.fillStyle = "#0b1429";
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(300, 0);
        c.lineTo(300, height);
        c.lineTo(272, height);
        c.lineTo(272, 172);
        c.arc(150, 172, 122, 0, Math.PI, true);
        c.lineTo(28, height);
        c.lineTo(0, height);
        c.fill();
        c.strokeStyle = "#26304a";
        c.lineWidth = 14;
        c.beginPath();
        c.arc(150, 172, 131, Math.PI, tau);
        c.stroke();
        for( let x = 0; x < 300; x += 30 ) {
            c.fillStyle = "#4e3d4b";
            c.fillRect(x, 7, 23, 8);
        }
        c.fillStyle = "#867076";
        c.fillRect(0, 0, 300, 4);
        c.fillStyle = "#38364a";
        c.fillRect(0, 16, 300, 6);
        c.fillRect(0, 127, 32, 7);
        c.fillRect(268, 127, 32, 7);
    }

    const cars = [], used = new Set(), loading = new Set();
    const passengers = ["fox", "bunny", "penguin", "bear", "panda", "elephant", "cat", "owl"];
    const library = screensaverLibrary(systemsDict);
    const covers = library.filter(item => !item.screenshot);
    const shots = library.filter(item => item.screenshot);
    const hasCovers = covers.length > 0, hasShots = shots.length > 0;
    function fillWindow(car, x, w, number) {
        // Deal from the shuffled batch without putting the outgoing pictures
        // straight back at the front. Take a fresh sample on the next circuit.
        const deck = car.wide ? shots : covers;
        if( !deck.length && (car.wide ? hasShots : hasCovers) ) {
            deck.push(...screensaverLibrary(systemsDict).filter(item => item.screenshot === car.wide));
        }
        const index = deck.findIndex(item => !used.has(item.src));
        const src = index === -1 ? null : deck.splice(index, 1)[0].src;
        const passenger = "/assets/animals/" + passengers[number % passengers.length] + ".svg";
        if( src ) {
            used.add(src);
            car.sources.push(src);
        }
        const image = new Image();
        loading.add(image);
        car.pending++;
        image.decoding = "async";
        image.onload = image.onerror = function() {
            if( closed ) return;
            const animal = image.getAttribute("src") === passenger;
            if( !image.naturalWidth && !animal ) {
                image.src = passenger;
                return;
            }
            loading.delete(image);
            car.pending--;
            if( !image.naturalWidth ) return;
            // Draw once into the car and release the full-resolution image.
            const c = car.body.getContext("2d"), h = 177;
            c.fillStyle = animal ? gradient(c, 35, 35+h, "#f8ce84", "#b75b40") : "#0d1523";
            c.fillRect(x, 35, w, h);
            const fit = Math.min(w/image.naturalWidth, h/image.naturalHeight);
            const a = image.naturalWidth * fit, b = image.naturalHeight * fit;
            // Some captures (especially stacked DS screens) are much narrower
            // than their window. Tint the mat without cropping the picture.
            if( !animal && (a < .9*w || b < .9*h) ) {
                const mat = document.createElement("canvas");
                mat.width = 8;
                mat.height = 6;
                mat.getContext("2d").drawImage(image, 0, 0, 8, 6);
                c.globalAlpha = .26;
                c.drawImage(mat, x, 35, w, h);
                c.globalAlpha = 1;
            }
            c.drawImage(image, x+(w-a)/2, 35+(animal ? h-b : (h-b)/2), a, b);
        };
        image.src = src || passenger;
    }
    function carriage(index, preferWide) {
        const wide = hasShots && (!hasCovers || preferWide);
        const windows = wide ? [25] : [26, 190], w = wide ? 306 : 140;
        const body = layer(364, 232, c => {
            c.fillStyle = "#0b1525";
            c.fillRect(0, 26, 356, 205);
            c.fillRect(0, 191, 364, 13);
            const paint = index % 2 ? ["#398384", "#164552", "#173b49"] : ["#bb5947", "#893c41", "#572b3c"];
            c.fillStyle = gradient(c, 30, 226, ...paint);
            c.fillRect(5, 27, 346, 198);
            c.fillStyle = "#e9a961";
            c.fillRect(6, 219, 344, 3);
            shape(c, "#0e192b", -1,27,9,10,25,6,331,6,347,10,358,27,358,32,-1,32);
            shape(c, "#38485b", 5,24,15,13,30,11,328,11,344,13,352,24);
            c.fillStyle = "#637183";
            c.fillRect(23, 12, 310, 2);
            for( const x of windows ) {
                c.fillStyle = "#172136";
                c.fillRect(x-6, 32, w+12, 184);
                c.strokeStyle = "#efb566";
                c.lineWidth = 2;
                c.strokeRect(x-3, 33, w+6, 181);
            }
            for( const x of [13, 178, 343] ) {
                if( wide && x === 178 ) continue;
                for( const y of [42, 123, 205] ) circle(c, x, y, 2, "#fed895");
            }
        });
        const car = {body: body.image, wide, pending: 0, sources: []};
        windows.forEach((x, i) => fillWindow(car, x, w, 2*index+i));
        return car;
    }

    function spokes(c) {
        c.translate(44, 44);
        circle(c, 0, 0, 44, "#0a1324");
        circle(c, 0, 0, 40, "#778191");
        circle(c, 0, 0, 36, "#943944");
        circle(c, 0, 0, 31, "#271d31");
        c.fillStyle = "#bf5147";
        for( let i = 0; i < 6; i++ ) {
            c.fillRect(-3, -32, 6, 64);
            c.rotate(Math.PI/6);
        }
        circle(c, 0, 0, 14, "#ae4745");
        circle(c, 0, 0, 8, "#ffc275");
    }
    function wheel(x, radius, angle) {
        ctx.save();
        ctx.translate(x, 264-radius);
        ctx.rotate(angle);
        ctx.drawImage(wheelImage.image, -radius, -radius, radius*2, radius*2);
        ctx.restore();
    }
    function driver(time, distance) {
        // A broad cone and soft edges let the trees show through the light.
        const light = ctx.createLinearGradient(395, 0, 702, 0);
        light.addColorStop(0, "#ffe49a6b");
        light.addColorStop(1, "#ffdf9900");
        shape(ctx, light, 395,96,702,28,702,215,395,126);
        ctx.save();
        for( let i = 0; i < 15; i++ ) {
            const age = (time*.19+i/15) % 1;
            const x = 332 - 375*age, y = 28 - 187*Math.sqrt(age) + 9*Math.sin(i*4+age*6);
            const r = 21 + 66*age;
            ctx.globalAlpha = (1-age)*.49;
            ctx.drawImage(smoke.image, x-r, y-r, 2*r, 2*r);
        }
        ctx.restore();
        const bob = Math.sin(distance/19)*1.7;
        if( engine.naturalWidth ) ctx.drawImage(engine, 0, bob, 432, 264);
        if( cocoa.naturalWidth ) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(33, 38+bob, 119, 92);
            ctx.clip();
            ctx.drawImage(cocoa, 33, 36+bob+2.3*Math.sin(time*2.3), 120, 96);
            ctx.restore();
        }
        halo(ctx, 396, 111+bob, 67, "#ffd471bd");
        circle(ctx, 393, 111+bob, 8, "#fff9d5");
        const angle = distance/44;
        for( const x of [73, 170, 267] ) wheel(x, 44, angle);
        wheel(352, 28, distance/28);
        // The connecting rod tracks all three eccentric crank pins.
        const x = 73 + Math.cos(angle)*20, y = 220 + Math.sin(angle)*20;
        ctx.fillStyle = "#101a2c";
        ctx.fillRect(x-4, y-6, 202, 12);
        ctx.fillStyle = "#e5ad72";
        ctx.fillRect(x, y-3, 194, 6);
        for( let i = 0; i < 3; i++ ) {
            circle(ctx, x+i*97, y, 9, "#462835");
            circle(ctx, x+i*97, y, 5, "#ffcf8b");
        }
    }

    function resize() {
        // A minimized window may briefly have a zero dimension.
        const aspect = Math.max(.3, Math.min(4, innerWidth / (innerHeight || 1)));
        width = Math.max(885, 810*aspect);
        height = width / aspect;
        const unit = Math.max(1, innerWidth) / width;
        rail = height * (height > 1000 ? .73 : .8);
        // Bound the backing store on 4K TVs and high-DPI phones.
        scale = Math.min(unit*devicePixelRatio, 1.25, Math.sqrt((lightweight ? 518400 : 1450000) / (width*height)));
        canvas.width = Math.round(width*scale);
        canvas.height = Math.round(height*scale);
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        sky = layer(width, height, night);
        peaks = layer(1800, 320, mountains);
        shore = layer(1600, 190, forest);
        bridge = layer(300, height-rail+24, viaduct);
        wheelImage = layer(88, 88, spokes);
        smoke = layer(128, 128, c => {
            const puff = c.createRadialGradient(64, 64, 9, 64, 64, 62);
            puff.addColorStop(0, "#ece5ee");
            puff.addColorStop(.58, "#d8cede9e");
            puff.addColorStop(1, "#ddcfee00");
            circle(c, 64, 64, 63, puff);
        });
        const count = Math.ceil((width*.963 - 432) / 364);
        while( cars.length < count ) {
            const i = cars.length;
            cars.push({current: carriage(i, i % 2 === 1), next: performance.now()+11000+i*4800});
        }
    }

    function render(now) {
        if( closed ) return;
        if( still ) nextFrame = setTimeout(() => render(performance.now()), 1000);
        else nextFrame = requestAnimationFrame(render);
        if( now-previous < 1000/(lightweight ? 20 : 30)-1 ) return;
        previous = now;
        const time = still ? 0 : (now-start) / 1000;
        ctx.drawImage(sky.image, 0, 0, width, height);
        const mx = moonX + width*.115*Math.sin(time*.018);
        const my = moonY + height*.041*Math.sin(time*.026);
        for( const {x,y} of stars ) {
            if( Math.hypot(x-mx, y-my) < moon.w/6 ) continue;
            const r = 3.5 + Math.sin(time*1.4+x)*2.3;
            shape(ctx, "#fff3d6", x-r,y,x-1,y-1,x,y-r*1.4,x+1,y-1,x+r,y,x+1,y+1,x,y+r*1.4,x-1,y+1);
        }
        ctx.drawImage(moon.image, mx-moon.w/2, my-moon.h/2, moon.w, moon.h);
        const hillScale = height/810;
        ctx.save();
        ctx.scale(Math.sqrt(hillScale), hillScale);
        scroll(peaks, 188, time*5);
        scroll(shore, 325, time*17);
        ctx.restore();
        const distance = time*148;
        const track = rail + Math.sin(time*.067)*23;
        scroll(bridge, track, distance);
        const x = width*.918 - 432 + Math.sin(time*.106)*width*.045;
        ctx.save();
        ctx.translate(x, track-264);
        driver(time, distance+x);
        for( const [i, car] of cars.entries() ) {
            const left = -(i+1)*364;
            if( left+364 < -x ) break;
            ctx.save();
            ctx.translate(left, 0);
            ctx.fillStyle = "#0c1628";
            ctx.fillRect(28, 220, 302, 21);
            for( const axle of [42, 96, 260, 314] ) wheel(axle, 24, (distance+x)/24);
            ctx.translate(0, Math.sin(distance/19-i*2)*1.25-7);
            ctx.drawImage(car.current.body, 0, 0, 364, 232);
            if( now >= car.next && library.length && !car.upcoming && !car.current.pending ) {
                // Alternate formats so even a single visible car on a phone
                // can show both covers and landscape screenshots.
                car.upcoming = carriage(i, !car.current.wide);
            }
            if( car.upcoming && !car.upcoming.pending ) {
                if( !car.fadeStart ) car.fadeStart = now;
                const fade = still ? 1 : Math.min(1, (now-car.fadeStart)/1300);
                ctx.globalAlpha = fade;
                ctx.drawImage(car.upcoming.body, 0, 0, 364, 232);
                ctx.globalAlpha = 1;
                if( fade === 1 ) {
                    car.current.sources.forEach(src => used.delete(src));
                    car.current = car.upcoming;
                    car.upcoming = car.fadeStart = null;
                    car.next = now + 16500;
                }
            }
            ctx.restore();
        }
        ctx.restore();
    }
    resize();
    window.addEventListener("resize", resize);
    render(start);
    return function stop() {
        closed = true;
        window.removeEventListener("resize", resize);
        if( still ) clearTimeout(nextFrame);
        else cancelAnimationFrame(nextFrame);
        for( const image of loading ) {
            image.onload = image.onerror = null;
            image.removeAttribute("src");
        }
        loading.clear();
    };
}
