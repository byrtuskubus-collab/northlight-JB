// Each node is either a question (yes / no) or a result.
var TREE = {
  start: {
    q: 'Do other devices on the same network (for example your phone on the same Wi-Fi) have internet?',
    help: 'Try opening any website on another device.',
    yes: 'thisDevice', no: 'allDevices'
  },

  // ---- Only this device is affected ----
  thisDevice: {
    q: 'On this device, is Airplane mode off and Wi-Fi switched on (or the network cable plugged in)?',
    yes: 'vpn', no: 'fixSwitch'
  },
  fixSwitch: {
    result: 'Switch the connection on', kind: 'action',
    steps: ['Turn Airplane mode off.', 'Switch Wi-Fi on and pick your network, or plug the network cable in firmly.', 'Test again. If it still fails, start over.']
  },
  vpn: {
    q: 'Is a VPN or proxy turned on?',
    help: 'Look for a VPN app or a VPN icon near the clock.',
    yes: 'vpnOff', no: 'restartPc'
  },
  vpnOff: {
    result: 'Try disconnecting the VPN', kind: 'action',
    steps: ['Disconnect the VPN and test again.', 'If it works without VPN, the VPN or its server is the problem. Tell IT which VPN you use.']
  },
  restartPc: {
    q: 'Restart this computer. Does the internet work now?',
    yes: 'solved', no: 'byIp'
  },
  byIp: {
    q: 'In your browser, open http://1.1.1.1 . Does a page load?',
    help: 'This address works without any name lookup.',
    yes: 'dnsThisDevice', no: 'adapterThisDevice'
  },
  dnsThisDevice: {
    result: 'Name lookup (DNS) problem on this device', kind: 'action',
    steps: ['The internet works, but website names are not resolved.', 'Run node tools/net-doctor.js and send the output to IT.', 'Do not change DNS settings yourself unless IT tells you to.']
  },
  adapterThisDevice: {
    result: 'This device cannot reach the internet', kind: 'action',
    steps: ['Other devices work, so the network is fine.', 'Forget the Wi-Fi network and join it again, or try a different cable or port.', 'Run node tools/net-doctor.js and send the output to IT.']
  },

  // ---- Everything is affected ----
  allDevices: {
    q: 'Are the router\'s power and status lights on?',
    help: 'The router is the box that provides your Wi-Fi.',
    yes: 'wan', no: 'power'
  },
  power: {
    result: 'The router has no power', kind: 'action',
    steps: ['Check the power cable and the wall socket or power strip.', 'Try another socket.', 'If there is still no light, the router may be broken. Contact IT or your provider.']
  },
  wan: {
    q: 'Does the router\'s internet light (often labelled WAN, Internet or a globe) show a problem - red, orange or off?',
    yes: 'line', no: 'restartRouter'
  },
  line: {
    result: 'The router has no connection to the provider', kind: 'action',
    steps: ['Check that the line cable (fibre, DSL or coax) is plugged in at the router and at the wall.', 'Check your provider\'s website or app for an outage.', 'Restart the router (see the next step), then call the provider if the light stays red or off.']
  },
  restartRouter: {
    q: 'Restart the router: unplug it for 30 seconds, plug it back in and wait 3 minutes. Does the internet work now?',
    yes: 'solved', no: 'routerByIp'
  },
  routerByIp: {
    q: 'On a device connected to the router, open http://1.1.1.1 . Does a page load?',
    yes: 'dnsAll', no: 'provider'
  },
  dnsAll: {
    result: 'The internet works, but names do not resolve (DNS)', kind: 'action',
    steps: ['The router reaches the internet but name lookup fails.', 'Contact IT or your provider and say that DNS is not working.', 'Run node tools/net-doctor.js and send the output.']
  },
  provider: {
    result: 'The router is not reaching the internet', kind: 'action',
    steps: ['Contact your internet provider.', 'Tell them: the router was restarted, the internet light status, and that http://1.1.1.1 does not load.']
  },

  solved: {
    result: 'Solved', kind: 'good',
    steps: ['The connection works again. If it keeps dropping, tell IT when it happens.']
  }
};

var card = document.getElementById('card');
var trailEl = document.getElementById('trail');
var backBtn = document.getElementById('back');
var path = ['start'];
var answers = [];

function el(tag, className, text) {
  var n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

function go(next, answer) {
  path.push(next);
  answers.push(answer);
  render();
}

function render() {
  var id = path[path.length - 1];
  var node = TREE[id];
  card.textContent = '';
  card.className = 'card';

  if (node.q) {
    card.appendChild(el('p', 'step', 'Question ' + path.length));
    card.appendChild(el('p', 'question', node.q));
    if (node.help) card.appendChild(el('p', 'help', node.help));
    var choices = el('div', 'choices');
    var yes = el('button', '', 'Yes');
    yes.type = 'button';
    yes.addEventListener('click', function () { go(node.yes, 'Yes'); });
    var no = el('button', '', 'No');
    no.type = 'button';
    no.addEventListener('click', function () { go(node.no, 'No'); });
    choices.appendChild(yes);
    choices.appendChild(no);
    card.appendChild(choices);
    yes.focus();
  } else {
    card.className = 'card result ' + node.kind;
    card.appendChild(el('h2', '', node.result));
    var ul = el('ul');
    node.steps.forEach(function (s) { ul.appendChild(el('li', '', s)); });
    card.appendChild(ul);
  }

  backBtn.disabled = path.length === 1;
  trailEl.textContent = answers.length ? 'Your answers: ' + answers.join(' â†’ ') : '';
}

backBtn.addEventListener('click', function () {
  if (path.length > 1) { path.pop(); answers.pop(); render(); }
});
document.getElementById('restart').addEventListener('click', function () {
  path = ['start']; answers = []; render();
});

render();
