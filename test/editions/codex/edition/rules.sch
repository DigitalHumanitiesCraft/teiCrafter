<?xml version="1.0" encoding="UTF-8"?>
<!-- Project rules of the codex trial edition, written for the tests of the
     core. They read a book with its companions in place: a line break that
     names a zone finds it in the facsimile, and every zone has its points. -->
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt1" defaultPhase="editing">
  <sch:title>Codex trial edition: project rules</sch:title>
  <sch:ns prefix="tei" uri="http://www.tei-c.org/ns/1.0"/>

  <sch:phase id="editing">
    <sch:active pattern="lines"/>
    <sch:active pattern="zones"/>
  </sch:phase>

  <sch:pattern id="lines">
    <sch:rule context="tei:lb[@facs][/tei:TEI/tei:facsimile]">
      <sch:let name="zone" value="substring(@facs, 2)"/>
      <sch:assert id="lb-zone" role="error" test="/tei:TEI/tei:facsimile//tei:zone[@xml:id = $zone]">The line break names the zone <sch:value-of select="@facs"/>, which the facsimile does not hold.</sch:assert>
    </sch:rule>
  </sch:pattern>

  <sch:pattern id="zones">
    <sch:rule context="tei:zone">
      <sch:assert id="zone-points" role="error" test="@points">The zone <sch:value-of select="@xml:id"/> has no points.</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>
