// Lazy loader for the generated data files (plain <script> tags so the page also works from file://)
window.SCR = {
  _d: {}, _w: {},
  put(k, v) {
    this._d[k] = v;
    for (const waiter of this._w[k] || []) waiter.resolve(v);
    delete this._w[k];
  },
  load(src, key) {
    if (this._d[key]) return Promise.resolve(this._d[key]);
    return new Promise((resolve, reject) => {
      if (this._w[key]) { this._w[key].push({resolve, reject}); return; }
      this._w[key] = [{resolve, reject}];
      const script = document.createElement('script');
      script.src = 'assets/' + src;
      script.onerror = () => {
        for (const waiter of this._w[key] || []) waiter.reject(new Error('Cannot load ' + src));
        delete this._w[key];
        script.remove();
      };
      document.head.appendChild(script);
    });
  }
};
