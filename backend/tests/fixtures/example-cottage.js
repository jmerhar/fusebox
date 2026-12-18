// A made-up cottage in the shape of the single-page prototype's data file, for the importer's
// tests: its circuits, the rails of its two panels, and the prototype's settings.
window.METERKAST_DATA = {
  "circuits": [
    {"id":"K1","current":"cooker","name":"Cooker","details":"Cooker","device":"Brightline MB-1 B20","prot":"RCD 1","phase":"L1"},
    {"id":"K2","current":"worktop sockets","name":"","details":"Bread maker and blender","device":"Brightline MB-1 B16","prot":"RCD 1","phase":"l1"},
    {"id":"K3","current":"landing lamps","name":"Ceiling lamps","details":"Landing, scullery and porch","device":"Brightline MB-1 C10","prot":"RCD 2 (shared)","phase":"L2"},
    {"id":"K4","current":"(no label)","name":"Air conditioner","details":"","device":"Brightline MB-3 C20 3-pole","prot":"RCD 2","phase":"3-phase"},
    {"id":"K5","current":"","name":"Washroom","details":"Towel rail","device":"Brightline RB-1 B16 30 mA","prot":"Own (RCBO)","phase":"L3"},
    {"id":"K6","current":"","name":"Garden","details":"","device":"Brightline RB-1 C16 30mA (RCBO)","prot":"Own","phase":"?"},
    {"id":"RCD 1","current":"","name":"","details":"","device":"Brightline RC-2 40 A 30 mA","prot":"-","phase":"L1"},
    {"id":"RCD 2","current":"","name":"","details":"","device":"Brightline RC-4 63 A 30 mA 4-pole","prot":"-","phase":"3-phase"},
    {"id":"SW","current":"","name":"Incomer","details":"","device":"Brightline IS-4 63 A 4-pole switch","prot":"-","phase":"3-phase"},
    {"id":"EM","current":"(no label)","name":"Power monitor","details":"","device":"Shelly EM","prot":"-","phase":"-"},
    {"id":"RCD 3","current":"","name":"","details":"Boathouse","device":"Brightline RC-4 40 A 300 mA 4P","prot":"RCD 2","phase":"3-phase"},
    {"id":"1","current":"","name":"Doorbell","details":"","device":"Brightline MB-1 B6","prot":"RCD 3","phase":"L1"},
    {"id":"S1","current":"","name":"Workbench","details":"","device":"Brightline MB-1 B16","prot":"RCD 3","phase":"L2"},
    {"id":"S2","current":"","name":"Lamp","details":"","device":"Brightline MB-1 B6","prot":"Main fuse","phase":"L3"},
    {"id":"S3","current":"","name":"Pond pump","details":"","device":"Brightline MB-1 B10 weatherproof pump breaker in the grey enclosure beside the boathouse door, behind the coiled mooring lines","prot":"RCD 9","phase":""},
    {"id":"SPD","current":"","name":"Surge protection","details":"","device":"Brightline Type 2 surge arrester","prot":"-","phase":"3-phase"},
    {"id":"PATH-LAMPS-NORTH-SIDE","current":"","name":"Path lamps","details":"","device":"Brightline MB-1 B6","prot":"RCD 3","phase":"L3"},
    {"id":"X9","current":"","name":"Spare","details":"","device":"Brightline MB-1 B16","prot":"-","phase":"L1"},
    {"id":"k1","current":"","name":"Cooker again","details":"","device":"Brightline MB-1 B20","prot":"RCD 1","phase":"L1"}
  ],
  "cfg": {
    "rows": [
      {"panel":"Scullery","name":"Upper rail","h":50,"cells":"K1, K2, K3, K4*3, _, K5*2, K6*2","print":true},
      {"panel":"Scullery","name":"","h":40,"cells":"RCD 1*2, RCD 2*4, -, SW*4, EM, Q7, K1","print":false},
      {"panel":"Boathouse","name":"","h":30,"cells":"RCD 3*4, 1, S1, S2, S3, SPD*2, PATH-LAMPS-NORTH-SIDE","print":true}
    ],
    "mw": 18,
    "details": false,
    "warn": true,
    "offX": 1.5,
    "offY": 0,
    "colors": {"RCD 1":"#D94F70","RCD 2":"#3a86ff","RCD 3":"#8ac926","Own RCD":"#6a4c93","No RCD":"#222222","Other":"grey","RCD 7":"#123456"}
  }
};
