import {describe,it,expect} from "vitest";
import {trustedEvolutionOrigin} from "../src/lib/evolution/trusted-origin";
describe("trusted Evolution callback origin",()=>{
  it("only falls back for the exact existing production Convex deployment",()=>{
    expect(trustedEvolutionOrigin(undefined,"https://colorful-narwhal-887.convex.cloud")).toBe("https://harness-lab-plum.vercel.app");
    expect(trustedEvolutionOrigin(undefined,"https://chatty-toucan-91.convex.cloud")).toBeUndefined();
    expect(trustedEvolutionOrigin(undefined,"https://colorful-narwhal-887.convex.cloud.evil.example")).toBeUndefined();
  });
  it("uses explicitly configured HTTPS origins and rejects malformed or credential-bearing values",()=>{
    expect(trustedEvolutionOrigin("https://preview.example/",undefined)).toBe("https://preview.example");
    for(const value of ["http://preview.example","https://user:pass@preview.example","https://preview.example/path","https://preview.example?x=1","not-a-url"])
      expect(trustedEvolutionOrigin(value,"https://colorful-narwhal-887.convex.cloud")).toBeUndefined();
  });
});
