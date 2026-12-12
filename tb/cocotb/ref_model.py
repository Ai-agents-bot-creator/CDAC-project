"""
tb/cocotb/ref_model.py — Golden Coherence & Home-Node Reference Model for 2x2 Mesh NoC
Matches tile_pkg.sv address decode:
  - offset: addr[5:0] (64 B cache line)
  - L1 set: addr[7:6]
  - L2 set: addr[10:8]
  - Home tile: addr[12:11] -> 0..3
"""

class MeshCoherenceRefModel:
    CORE_LOAD = 0
    CORE_STORE = 1
    CORE_FLUSH = 2

    def __init__(self, tiles: int = 4):
        self.tiles = tiles
        self.mem: dict[int, int] = {}
        self.l1: list[dict[int, tuple[str, int]]] = [{} for _ in range(tiles)]

    @staticmethod
    def line_addr(addr: int) -> int:
        return addr & ~0x3F

    @staticmethod
    def home_tile(addr: int) -> int:
        return (addr >> 11) & 0x3

    def apply_load(self, tile: int, addr: int) -> tuple[int, bool]:
        la = self.line_addr(addr)
        if la in self.l1[tile]:
            _, val = self.l1[tile][la]
            return val, True
        val = self.mem.get(la, 0)
        owners = [t for t in range(self.tiles) if t != tile and la in self.l1[t]]
        for t in owners:
            st, oval = self.l1[t][la]
            if st == "M":
                val = oval
                self.mem[la] = oval
            self.l1[t][la] = ("S", oval)
        new_st = "S" if owners else "E"
        self.l1[tile][la] = (new_st, val)
        return val, False

    def apply_store(self, tile: int, addr: int, line_val: int) -> bool:
        la = self.line_addr(addr)
        was_hit = la in self.l1[tile] and self.l1[tile][la][0] in ("E", "M")
        for t in range(self.tiles):
            if t != tile and la in self.l1[t]:
                self.l1[t].pop(la, None)
        self.l1[tile][la] = ("M", line_val)
        return was_hit

    def apply_flush(self, tile: int, addr: int) -> None:
        la = self.line_addr(addr)
        if la in self.l1[tile]:
            st, val = self.l1[tile].pop(la)
            if st == "M":
                self.mem[la] = val
